import { Constants } from "@/lib/supabase/database.types"
import type { Enums } from "@/lib/supabase/database.types"
import { formatInPht } from "@/lib/time"

export type Semester = Enums<"semester">

/** The semesters in the order they run, from the generated enum. */
export const SEMESTERS: readonly Semester[] = Constants.public.Enums.semester

const SEMESTER_LABELS: Record<Semester, string> = {
  "1st_sem": "1st semester",
  "2nd_sem": "2nd semester",
}

/** "1st semester". */
export function semesterLabel(semester: Semester): string {
  return SEMESTER_LABELS[semester]
}

export type TermKey = { academicYear: string; semester: Semester }

/** "1st semester 2026-2027". */
export function termLabel(term: TermKey): string {
  return `${semesterLabel(term.semester)} ${term.academicYear}`
}

/**
 * The semester that follows `current` (1st goes to the 2nd of the same
 * school year, 2nd to the 1st of the next), to prefill the start form; null
 * when no semester has started.
 */
export function nextTerm(current: TermKey | null): TermKey | null {
  if (!current) return null
  if (current.semester === "1st_sem") {
    return { academicYear: current.academicYear, semester: "2nd_sem" }
  }
  const start = Number(current.academicYear.slice(0, 4)) + 1
  return { academicYear: `${start}-${start + 1}`, semester: "1st_sem" }
}

/** "Dec 1, 2026 8:00 AM PHT". */
export function formatWindowTime(instant: Date | string): string {
  return `${formatInPht(instant, "MMM d, yyyy h:mm a")} PHT`
}
