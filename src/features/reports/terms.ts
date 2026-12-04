import { Constants } from "@/lib/supabase/database.types"
import type { Enums } from "@/lib/supabase/database.types"
import { formatInPht, phtDaysBetween } from "@/lib/time"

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

function inDays(days: number): string {
  if (days <= 0) return "today"
  return days === 1 ? "in 1 day" : `in ${days} days`
}

/**
 * The window's status line on the term controls, at `now`: "Open now ·
 * closes in 3 days", "Opens in 2 days" or "Closed", counted in Manila
 * calendar days. Null while the window isn't set. Display only: open means
 * `opens_at <= now < closes_at`, as `private.is_report_window_open()` says,
 * and the commands stay the authority.
 */
export function windowStatus(
  opensAt: string | null,
  closesAt: string | null,
  now: Date
): string | null {
  if (!opensAt || !closesAt) return null
  const opens = new Date(opensAt)
  const closes = new Date(closesAt)
  if (now < opens) {
    const label = inDays(phtDaysBetween(now, opens))
    return `Opens ${label}`
  }
  if (now < closes) {
    return `Open now · closes ${inDays(phtDaysBetween(now, closes))}`
  }
  return "Closed"
}

/** "Dec 1, 2026 8:00 AM PHT". */
export function formatWindowTime(instant: Date | string): string {
  return `${formatInPht(instant, "MMM d, yyyy h:mm a")} PHT`
}
