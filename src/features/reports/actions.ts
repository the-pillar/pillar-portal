"use server"

import { revalidatePath } from "next/cache"
import { after } from "next/server"

import {
  createSignedReadUrl,
  deleteStoredFile,
  discardUpload,
  DOCX_TYPE,
  type FileErrorCode,
  promoteUpload,
} from "@/features/files"
import { mapCommandError } from "@/lib/map-command-error"
import { recordErrorEvent } from "@/lib/record-error-event"
import { ADMIN_AREA, MEMBER_AREA } from "@/lib/revalidate-paths"
import { createClient } from "@/lib/supabase/server"
import { phtInputToUtc } from "@/lib/time"

import type { ReportErrorCode } from "./errors"
import {
  acceptReportSchema,
  replaceTargetSchema,
  reportIdSchema,
  reportUploadIdSchema,
  reportWindowSchema,
  sendBackReportSchema,
  termCreateSchema,
} from "./schemas"
import type { Semester } from "./terms"

// AD-3's result shape.
export type ReportCommandState =
  { ok: true } | { ok: false; code: ReportErrorCode }

// The codes the commands raise that the page has copy for, returned as is and
// never recorded (reports.not_admin included: the page never offers a
// non-admin these, but a stale session gets its copy). Anything else is
// `reports.save_failed`, recorded after the response; a parse failure never
// is.
const COMMAND_ERROR_CODES: ReadonlySet<ReportErrorCode> = new Set([
  "auth.not_active",
  "reports.term_exists",
  "reports.term_not_later",
  "reports.invalid_year",
  "reports.window_order",
  "reports.no_current_term",
  "reports.not_admin",
])

/**
 * Starts a semester and makes it current (AD-3): create_term decides who may
 * and whether it comes after the current one; this only parses, calls it,
 * maps the error and revalidates the admin area. A bad year returns
 * `reports.invalid_year` without calling.
 */
export async function createTermAction(
  input: unknown
): Promise<ReportCommandState> {
  const parsed = termCreateSchema.safeParse(input)
  if (!parsed.success) {
    const invalidYear = parsed.error.issues.some(
      (issue) => issue.path[0] === "academicYear"
    )
    return {
      ok: false,
      code: invalidYear ? "reports.invalid_year" : "reports.save_failed",
    }
  }

  const supabase = await createClient()
  const { error } = await supabase.rpc("create_term", {
    academic_year: parsed.data.academicYear,
    semester: parsed.data.semester as Semester,
  })
  if (error) {
    return {
      ok: false,
      code: mapCommandError(error, COMMAND_ERROR_CODES, "reports.save_failed", {
        route: "action createTermAction",
        entityType: "term",
      }),
    }
  }

  revalidatePath(ADMIN_AREA, "layout")
  return { ok: true }
}

/**
 * Sets the current term's collection window (AD-3). The two Philippine-time
 * inputs become UTC instants here; set_report_window checks the caller, the
 * order and that a term exists.
 */
export async function setReportWindowAction(
  input: unknown
): Promise<ReportCommandState> {
  const parsed = reportWindowSchema.safeParse(input)
  if (!parsed.success) {
    const order = parsed.error.issues.some(
      (issue) => issue.message === "reports.window_order"
    )
    return {
      ok: false,
      code: order ? "reports.window_order" : "reports.save_failed",
    }
  }

  const supabase = await createClient()
  const { error } = await supabase.rpc("set_report_window", {
    opens_at: phtInputToUtc(parsed.data.opensAt).toISOString(),
    closes_at: phtInputToUtc(parsed.data.closesAt).toISOString(),
  })
  if (error) {
    return {
      ok: false,
      code: mapCommandError(error, COMMAND_ERROR_CODES, "reports.save_failed", {
        route: "action setReportWindowAction",
        entityType: "term",
      }),
    }
  }

  revalidatePath(ADMIN_AREA, "layout")
  return { ok: true }
}

// What record_report_file raises that the uploader has copy for. Anything else
// is `files.upload_failed`, recorded after the response.
const RECORD_ERROR_CODES: ReadonlySet<FileErrorCode> = new Set([
  "auth.not_active",
  "files.not_found",
  "reports.exists",
  "reports.window_closed",
  "reports.stale",
])

export type ReportUploadResult =
  { ok: true } | { ok: false; code: FileErrorCode }

/**
 * Finalizes a report upload (AD-10): the files slice reads the staging bytes,
 * validates them by content and promotes them under the path the database
 * derived; then record_report_file, under the member's session, decides
 * whether the report may be recorded. If it refuses, both objects are
 * deleted and nothing is recorded; on success the staging object goes and the
 * member area re-reads.
 */
export async function finalizeReportUploadAction(
  uploadId: unknown
): Promise<ReportUploadResult> {
  const parsed = reportUploadIdSchema.safeParse(uploadId)
  if (!parsed.success) return { ok: false, code: "files.not_found" }

  const promoted = await promoteUpload(parsed.data)
  if (!promoted.ok) return { ok: false, code: promoted.code }

  const supabase = await createClient()
  const { error } = await supabase.rpc("record_report_file", {
    upload_id: parsed.data,
  })
  if (error) {
    // The response may be lost after the commit: if a report already holds
    // the promoted path the record succeeded. Delete the promoted object only
    // when the re-read shows none does; if the re-read fails, keep it.
    const { data: row, error: readError } = await supabase
      .from("accomplishment_reports")
      .select("id")
      .eq("file_path", promoted.path)
      .maybeSingle()
    if (!row) {
      if (!readError) await discardUpload(parsed.data, promoted.path)
      return {
        ok: false,
        code: mapCommandError(
          error,
          RECORD_ERROR_CODES,
          "files.upload_failed",
          {
            route: "action finalizeReportUploadAction",
            entityType: "report",
          }
        ),
      }
    }
  }

  await discardUpload(parsed.data)
  revalidatePath(MEMBER_AREA, "layout")
  return { ok: true }
}

/**
 * Replaces the caller's report file (AD-10): the same finalize as the first
 * upload, but `record_report_file` is given the file version the page showed
 * and swaps the file atomically (stale if it moved). The object the report
 * held before is deleted only after the record committed, and only if it is
 * still the version the member replaced; on any failure the prior file is
 * untouched and the new objects are deleted. Bound in the page with the
 * report and version it rendered.
 */
export async function replaceReportFileAction(
  target: unknown,
  uploadId: unknown
): Promise<ReportUploadResult> {
  const parsedTarget = replaceTargetSchema.safeParse(target)
  const parsedUpload = reportUploadIdSchema.safeParse(uploadId)
  if (!parsedTarget.success || !parsedUpload.success) {
    return { ok: false, code: "files.not_found" }
  }
  const { reportId, fileVersion } = parsedTarget.data

  const supabase = await createClient()
  // The path the report holds now, read before anything changes; a failed
  // read only means the old object is left for later.
  const { data: before } = await supabase
    .from("accomplishment_reports")
    .select("file_path, file_version")
    .eq("id", reportId)
    .maybeSingle()

  const promoted = await promoteUpload(parsedUpload.data)
  if (!promoted.ok) return { ok: false, code: promoted.code }

  const { data: recorded, error } = await supabase.rpc("record_report_file", {
    upload_id: parsedUpload.data,
    expected_file_version: fileVersion,
  })
  let committedId: string | null = recorded ?? null
  if (error) {
    // The response may be lost after the commit: if a report already holds
    // the promoted path the swap happened. Delete the new objects only when
    // the re-read shows none does; if the re-read fails, keep them.
    const { data: row, error: readError } = await supabase
      .from("accomplishment_reports")
      .select("id")
      .eq("file_path", promoted.path)
      .maybeSingle()
    if (!row) {
      if (!readError) await discardUpload(parsedUpload.data, promoted.path)
      return {
        ok: false,
        code: mapCommandError(
          error,
          RECORD_ERROR_CODES,
          "files.upload_failed",
          {
            route: "action replaceReportFileAction",
            entityType: "report",
            entityId: reportId,
          }
        ),
      }
    }
    committedId = row.id
  }

  await discardUpload(parsedUpload.data)
  if (
    before &&
    before.file_version === fileVersion &&
    before.file_path !== promoted.path &&
    committedId === reportId
  ) {
    await deleteStoredFile(before.file_path)
  }
  revalidatePath(MEMBER_AREA, "layout")
  return { ok: true }
}

export type OpenReportFileResult =
  { ok: true; url: string } | { ok: false; code: ReportErrorCode }

/**
 * A 60-second signed URL for one click on Open file or Download (AD-10),
 * minted under the member's own session so the storage policy decides. A DOCX
 * is an attachment, and so is any file asked for with `attachment` (the admin
 * table's Download). The URL is returned to that click only: never stored,
 * logged or emailed.
 */
export async function openReportFileAction(
  reportId: unknown,
  attachment: unknown = false
): Promise<OpenReportFileResult> {
  const parsed = reportIdSchema.safeParse(reportId)
  if (!parsed.success) return { ok: false, code: "reports.open_failed" }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from("accomplishment_reports")
    .select("file_path, file_name, file_mime")
    .eq("id", parsed.data)
    .maybeSingle()
  if (error) {
    after(() =>
      recordErrorEvent(error, {
        route: "action openReportFileAction",
        entityType: "report",
        entityId: parsed.data,
      })
    )
    return { ok: false, code: "reports.open_failed" }
  }
  if (!data) return { ok: false, code: "reports.open_failed" }

  const url = await createSignedReadUrl(
    data.file_path,
    data.file_mime === DOCX_TYPE || attachment === true
      ? data.file_name
      : undefined
  )
  if (!url) {
    after(() =>
      recordErrorEvent(
        { code: "files.storage_failed" },
        {
          route: "action openReportFileAction",
          entityType: "report",
          entityId: parsed.data,
        }
      )
    )
    return { ok: false, code: "reports.open_failed" }
  }
  return { ok: true, url }
}

// The codes accept_report and send_back_report raise that the drawer has copy
// for. Anything else is `reports.save_failed`, recorded after the response.
const REVIEW_ERROR_CODES: ReadonlySet<ReportErrorCode> = new Set([
  "auth.not_active",
  "reports.not_admin",
  "reports.not_found",
  "reports.own_report",
  "reports.stale",
  "reports.not_reviewable",
  "reports.invalid_note",
])

/**
 * Accepts a report (AD-3): accept_report decides who may, and whether the
 * file is still the version the reviewer opened and the status still allows
 * it. This parses, calls it, maps the error and revalidates the admin and
 * member areas.
 */
export async function acceptReportAction(
  input: unknown
): Promise<ReportCommandState> {
  const parsed = acceptReportSchema.safeParse(input)
  if (!parsed.success) return { ok: false, code: "reports.save_failed" }

  const supabase = await createClient()
  const { error } = await supabase.rpc("accept_report", {
    report_id: parsed.data.reportId,
    expected_file_version: parsed.data.fileVersion,
  })
  if (error) {
    return {
      ok: false,
      code: mapCommandError(error, REVIEW_ERROR_CODES, "reports.save_failed", {
        route: "action acceptReportAction",
        entityType: "report",
        entityId: parsed.data.reportId,
      }),
    }
  }

  revalidatePath(ADMIN_AREA, "layout")
  revalidatePath(MEMBER_AREA, "layout")
  return { ok: true }
}

/**
 * Sends a report back with a note (AD-3): send_back_report queues the
 * member's one report_notice email in its own transaction. A blank or
 * over-long note returns `reports.invalid_note` without calling.
 */
export async function sendBackReportAction(
  input: unknown
): Promise<ReportCommandState> {
  const parsed = sendBackReportSchema.safeParse(input)
  if (!parsed.success) {
    const note = parsed.error.issues.some((issue) => issue.path[0] === "note")
    return {
      ok: false,
      code: note ? "reports.invalid_note" : "reports.save_failed",
    }
  }

  const supabase = await createClient()
  const { error } = await supabase.rpc("send_back_report", {
    report_id: parsed.data.reportId,
    note: parsed.data.note,
    expected_file_version: parsed.data.fileVersion,
  })
  if (error) {
    return {
      ok: false,
      code: mapCommandError(error, REVIEW_ERROR_CODES, "reports.save_failed", {
        route: "action sendBackReportAction",
        entityType: "report",
        entityId: parsed.data.reportId,
      }),
    }
  }

  revalidatePath(ADMIN_AREA, "layout")
  revalidatePath(MEMBER_AREA, "layout")
  return { ok: true }
}
