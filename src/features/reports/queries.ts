import "server-only"

import { createClient } from "@/lib/supabase/server"

import type { Semester } from "./terms"

export type CurrentTerm = {
  id: string
  academicYear: string
  semester: Semester
  /** ISO instants, or null while the window is unset. */
  opensAt: string | null
  closesAt: string | null
}

/**
 * The current semester, or null before one is started. RLS lets active
 * members read `terms`; a failed read throws, so an outage never looks like
 * "no semester".
 */
export async function getCurrentTerm(): Promise<CurrentTerm | null> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("terms")
    .select("id, academic_year, semester, opens_at, closes_at")
    .eq("is_current", true)
    .maybeSingle()
  if (error) throw new Error(`getCurrentTerm: ${error.message}`)
  if (!data) return null
  return {
    id: data.id,
    academicYear: data.academic_year,
    semester: data.semester,
    opensAt: data.opens_at,
    closesAt: data.closes_at,
  }
}

export type MyReport = {
  id: string
  fileName: string
  status: "submitted" | "accepted" | "needs_revision"
  submittedAt: string
}

/**
 * The member's own report for a term, or null before they submit one. RLS
 * lets admins read every report, so the member id is part of the query. A
 * failed read throws.
 */
export async function getMyReport(
  termId: string,
  memberId: string
): Promise<MyReport | null> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("accomplishment_reports")
    .select("id, file_name, status, submitted_at")
    .eq("term_id", termId)
    .eq("member_id", memberId)
    .maybeSingle()
  if (error) throw new Error(`getMyReport: ${error.message}`, { cause: error })
  if (!data) return null
  return {
    id: data.id,
    fileName: data.file_name,
    status: data.status,
    submittedAt: data.submitted_at,
  }
}

/** Whether the database offers the uploader to this member right now
 *  (`can_create_report`): an open window and no report this term. */
export async function canCreateReport(): Promise<boolean> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("can_create_report")
  if (error) {
    throw new Error(`canCreateReport: ${error.message}`, { cause: error })
  }
  return data === true
}
