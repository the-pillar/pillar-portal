// Error codes the files slice's actions return, and the copy each shows
// (EXPERIENCE.md › Upload rejected, Uploads paused). Raw storage or database
// errors never reach the UI; any other code is `files.upload_failed`. The
// first-draft lines, which EXPERIENCE.md has no copy for yet, are
// `reports.exists`, `reports.stale`, `files.not_found`, `auth.not_active` and
// `files.upload_failed`.
//
// `reports.window_closed`, `reports.exists` and `reports.stale` are the
// purpose's own refusals, which `authorize_upload` and `record_report_file`
// raise and the uploader relays. No imports: client-safe.
export const FILE_ERROR_COPY = {
  "files.wrong_type": "Please upload a .pdf or .docx.",
  "files.too_big":
    "That file is over the 10 MB limit. Download it as a PDF, or shrink its pictures.",
  "files.not_document":
    "This file doesn't look like a real PDF or Word document. Try exporting it again.",
  "files.unsafe_docx":
    "This Word file can't be checked safely. Save it as a PDF and upload that instead.",
  "files.budget_full":
    "Uploads are paused — storage is full. Tell the Editorial Board.",
  "reports.window_closed": "Report uploads just closed for this semester.",
  "reports.exists": "You've already submitted a report for this semester.",
  "reports.stale":
    "Your report changed since this page loaded — reload and try again.",
  "files.not_found": "That upload expired — choose the file again.",
  "auth.not_active": "Sign in to do that.",
  "files.upload_failed": "Couldn't upload — try again.",
} as const

export type FileErrorCode = keyof typeof FILE_ERROR_COPY

export function fileErrorMessage(code: FileErrorCode): string {
  return FILE_ERROR_COPY[code]
}

/** The copy for the connection dropping mid-upload (EXPERIENCE.md). */
export const UPLOAD_STOPPED_COPY =
  "Upload stopped — check your connection and try again. Your last file is still saved."

/** Client-side picks, before any request (EXPERIENCE.md › Upload rejected). */
export function wrongTypeMessage(extension: string): string {
  return extension
    ? `That's a .${extension} — please upload a .pdf or .docx.`
    : "Please upload a .pdf or .docx."
}

export function tooBigMessage(bytes: number): string {
  // Rounded up to one decimal, so a file just over the limit never reads as
  // "10 MB" (10.04 MB → 10.1 MB; 14 MB stays 14 MB).
  const mb = (Math.ceil((bytes / (1024 * 1024)) * 10) / 10).toString()
  return `That file is ${mb} MB — the limit is 10 MB. Download it as a PDF, or shrink its pictures.`
}
