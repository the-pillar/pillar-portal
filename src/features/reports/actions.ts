"use server"

import { revalidatePath } from "next/cache"

import { mapCommandError } from "@/lib/map-command-error"
import { ADMIN_AREA } from "@/lib/revalidate-paths"
import { createClient } from "@/lib/supabase/server"
import { phtInputToUtc } from "@/lib/time"

import type { ReportErrorCode } from "./errors"
import { reportWindowSchema, termCreateSchema } from "./schemas"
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
