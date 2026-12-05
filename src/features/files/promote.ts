import "server-only"

import { after } from "next/server"

import { mapCommandError } from "@/lib/map-command-error"
import { recordErrorEvent } from "@/lib/record-error-event"
import { createClient } from "@/lib/supabase/server"

import type { FileErrorCode } from "./errors"
import { MAX_UPLOAD_BYTES } from "./limits"
import {
  downloadStaged,
  markValidated,
  removeObjects,
  stagedSize,
  stagingPath,
  storeValidated,
} from "./storage"
import { validateDocument } from "./validate"

// An unexpected Storage fault, recorded after the response (code and entity
// only).
function recordStorageFault(uploadId: string) {
  after(() =>
    recordErrorEvent(
      { code: "files.storage_failed" },
      { route: "promoteUpload", entityType: "upload", entityId: uploadId }
    )
  )
}

export type PromoteResult =
  { ok: true; path: string } | { ok: false; code: FileErrorCode }

const MARK_ERROR_CODES: ReadonlySet<FileErrorCode> = new Set([
  "files.not_found",
  "files.not_document",
])

/**
 * Deletes an upload's staging object and, once promoted, its final object.
 * Best effort: the daily sweep removes leftover staging objects only, never a
 * promoted one.
 */
export async function discardUpload(
  uploadId: string,
  promotedPath?: string
): Promise<void> {
  await removeObjects(
    promotedPath
      ? [stagingPath(uploadId), promotedPath]
      : [stagingPath(uploadId)]
  )
}

/**
 * Finalize's server half (AD-10), under the caller's session: load the intent
 * (RLS shows only the owner's), read the staging object's size and bytes
 * through the admin client, validate them by content, have the database mark
 * the intent validated (it derives the path) and write the validated bytes
 * there with the validated type. On any failure the staging object is deleted
 * and nothing is promoted. The caller then records the file and, if that
 * fails, discards the promoted object too.
 */
export async function promoteUpload(uploadId: string): Promise<PromoteResult> {
  const supabase = await createClient()
  const { data: intent, error } = await supabase
    .from("upload_intents")
    .select("id, status, expires_at, declared_size, declared_type")
    .eq("id", uploadId)
    .maybeSingle()
  if (error) throw new Error(`promoteUpload: ${error.message}`)
  if (!intent || intent.status !== "authorized") {
    return { ok: false, code: "files.not_found" }
  }

  const fail = async (code: FileErrorCode): Promise<PromoteResult> => {
    await discardUpload(uploadId)
    return { ok: false, code }
  }

  // Expired: the reservation is gone, so the staging object goes too.
  if (new Date(intent.expires_at) <= new Date()) return fail("files.not_found")

  const size = await stagedSize(uploadId)
  if (size === null) return { ok: false, code: "files.not_found" }
  if (size > MAX_UPLOAD_BYTES) return fail("files.too_big")
  // The reservation covered the declared size; more bytes than that is a
  // different file from the one the member said they were sending.
  if (size > intent.declared_size) return fail("files.not_document")

  const bytes = await downloadStaged(uploadId)
  if (!bytes) {
    recordStorageFault(uploadId)
    return fail("files.upload_failed")
  }

  const verdict = validateDocument(bytes, intent.declared_type)
  if (!verdict.ok) return fail(verdict.code)

  const marked = await markValidated(uploadId, verdict.mime, bytes.length)
  if ("error" in marked) {
    return fail(
      mapCommandError(marked.error, MARK_ERROR_CODES, "files.upload_failed", {
        route: "promoteUpload",
        entityType: "upload",
      })
    )
  }

  if (!(await storeValidated(marked.path, bytes, verdict.mime))) {
    recordStorageFault(uploadId)
    return fail("files.upload_failed")
  }
  return { ok: true, path: marked.path }
}

/**
 * Deletes one promoted object, after the record that replaced it committed
 * (AD-10). Best effort: a failure is recorded as `files.storage_failed` and
 * leaves an orphan, never a broken report. Returns whether it was deleted.
 */
export async function deleteStoredFile(path: string): Promise<boolean> {
  const removed = await removeObjects([path])
  if (!removed) {
    after(() =>
      recordErrorEvent(
        { code: "files.storage_failed" },
        { route: "deleteStoredFile", entityType: "upload" }
      )
    )
  }
  return removed
}
