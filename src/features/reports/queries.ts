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
