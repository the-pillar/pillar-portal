// Error codes the reports slice's actions return, and the copy each shows.
// Raw database errors never reach the UI; any code not listed is
// `reports.save_failed`. EXPERIENCE.md has no copy for these yet, so the
// lines are first-draft (the stale and open-failure lines most of all).
export const REPORT_ERROR_COPY = {
  "auth.not_active": "Sign in to do that.",
  "reports.term_exists": "That semester already exists.",
  "reports.term_not_later": "Start a semester after the current one.",
  "reports.invalid_year": "Enter the school year like 2026-2027.",
  "reports.window_order": "The window has to close after it opens.",
  "reports.no_current_term": "Start a semester first.",
  "reports.not_admin": "Only the Editorial Board can do that.",
  "reports.exists": "You've already submitted a report for this semester.",
  "reports.window_closed": "Report uploads just closed for this semester.",
  "reports.stale":
    "Your report changed since this page loaded — reload and try again.",
  "reports.not_found": "That report is gone — reload the page.",
  "reports.own_report": "You can't review your own report.",
  "reports.not_reviewable":
    "Something changed since you opened this. Review the latest and try again.",
  "reports.invalid_note": "Add a note so they know what to fix.",
  "reports.open_failed": "Couldn't open the file — try again.",
  "reports.export_too_many": "Select up to 100 files per export",
  "reports.export_too_large":
    "That's too much to export at once — select fewer files.",
  "reports.invalid_export": "Export failed — try again, or export fewer files.",
  "reports.save_failed": "Couldn't save — try again.",
} as const

export type ReportErrorCode = keyof typeof REPORT_ERROR_COPY

export function reportErrorMessage(code: ReportErrorCode): string {
  return REPORT_ERROR_COPY[code]
}

const REVIEW_STALE =
  "This report was replaced while you were reviewing — reload to see the new file."

/** The review drawer's copy: `reports.stale` speaks to the reviewer here. */
export function reviewErrorMessage(code: ReportErrorCode): string {
  return code === "reports.stale" ? REVIEW_STALE : reportErrorMessage(code)
}
