import { formatInPht, phtDaysBetween } from "@/lib/time"

// The report window's copy, shared by What's mine and My report (EXPERIENCE.md
// › Report card, Report uploads not open yet, Report collection closed).
// Display only: whether an upload is accepted is the database's call
// (`can_create_report`, `report_capabilities`).

/** "Dec 1, 8:00 AM". */
export function dayAndTime(instant: string): string {
  return `${formatInPht(instant, "MMM d")}, ${formatInPht(instant, "h:mm a")}`
}

/** Whether `opens_at <= now < closes_at`, as `is_report_window_open` says. */
export function isWindowOpen(
  opensAt: string | null,
  closesAt: string | null,
  now: Date
): boolean {
  if (!opensAt || !closesAt) return false
  return new Date(opensAt) <= now && now < new Date(closesAt)
}

/** What the member sees while the uploader is hidden. */
export function windowLine(
  opensAt: string | null,
  closesAt: string | null,
  now: Date
): string {
  if (!opensAt || !closesAt) return "Uploads open soon."
  if (now < new Date(opensAt)) return `Uploads open ${dayAndTime(opensAt)}.`
  return `Uploads closed ${formatInPht(closesAt, "MMM d")}. Missed it? Message the Editorial Board.`
}

/** "Due Dec 15, 5:30 PM", with "(3 days left)" in the last three Manila days
 *  and "(last day)" on the closing day. */
export function dueLine(closesAt: string, now: Date): string {
  const days = phtDaysBetween(now, closesAt)
  const due = `Due ${dayAndTime(closesAt)}`
  if (days === 0) return `${due} (last day)`
  if (days === 1) return `${due} (1 day left)`
  if (days >= 2 && days <= 3) return `${due} (${days} days left)`
  return due
}
