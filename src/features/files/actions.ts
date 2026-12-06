"use server"

import { after } from "next/server"

import { mapCommandError } from "@/lib/map-command-error"
import { recordErrorEvent } from "@/lib/record-error-event"
import { createClient } from "@/lib/supabase/server"

import type { FileErrorCode } from "./errors"
import { uploadStartSchema } from "./schemas"
import { createStagingUpload } from "./storage"

export type StartUploadResult =
  | { ok: true; data: { uploadId: string; signedUrl: string } }
  | { ok: false; code: FileErrorCode }

// The codes authorize_upload raises that the uploader has copy for, returned
// as is and never recorded. Anything else is `files.upload_failed`, recorded
// after the response.
const START_ERROR_CODES: ReadonlySet<FileErrorCode> = new Set([
  "auth.not_active",
  "files.wrong_type",
  "files.too_big",
  "files.budget_full",
  "reports.window_closed",
  "reports.exists",
])

/**
 * Starts an upload (AD-10): authorize_upload checks the caller, the window
 * and the budget and holds the reservation; the browser then PUTs the bytes to
 * the one-time signed URL. A bad size or type returns its code without
 * calling.
 */
export async function startUploadAction(
  input: unknown
): Promise<StartUploadResult> {
  const parsed = uploadStartSchema.safeParse(input)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]?.path[0]
    return {
      ok: false,
      code:
        issue === "size"
          ? "files.too_big"
          : issue === "type"
            ? "files.wrong_type"
            : "files.upload_failed",
    }
  }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("authorize_upload", {
    purpose: parsed.data.purpose,
    declared_size: parsed.data.size,
    declared_type: parsed.data.type,
    file_name: parsed.data.fileName,
    target_id: parsed.data.targetId,
  })
  if (error) {
    return {
      ok: false,
      code: mapCommandError(error, START_ERROR_CODES, "files.upload_failed", {
        route: "action startUploadAction",
        entityType: "upload",
      }),
    }
  }

  const signed = await createStagingUpload(data)
  if (!signed) {
    after(() =>
      recordErrorEvent(
        { code: "files.storage_failed" },
        {
          route: "action startUploadAction",
          entityType: "upload",
          entityId: data,
        }
      )
    )
    return { ok: false, code: "files.upload_failed" }
  }
  return { ok: true, data: { uploadId: data, signedUrl: signed.signedUrl } }
}
