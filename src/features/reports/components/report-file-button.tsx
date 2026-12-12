"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"

import { openReportFileAction } from "../actions"
import { reportErrorMessage } from "../errors"

/**
 * Open file (a PDF opens in this tab) or Download (a Word file, or any file
 * the admin table downloads: `download` asks for an attachment), per click:
 * the Server Action mints a 60-second signed URL for this tap only, so no URL
 * is ever rendered into the page. Both navigate this tab, which works in a
 * phone's in-app browser where a new tab opened after an await may be
 * blocked; a Word file is an attachment, so the page stays put.
 */
export function ReportFileButton({
  reportId,
  download,
  fileName,
}: {
  reportId: string
  /** A Word file, or a download from the admin table: the response is an
   *  attachment, not a tab. */
  download: boolean
  fileName: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function open() {
    if (busy) return
    setError(null)
    setBusy(true)
    try {
      const result = await openReportFileAction(reportId, download)
      if (!result.ok) {
        setError(reportErrorMessage(result.code))
        return
      }
      window.location.assign(result.url)
    } catch {
      setError(reportErrorMessage("reports.open_failed"))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        aria-disabled={busy || undefined}
        aria-label={`${download ? "Download" : "Open file"}: ${fileName}`}
        onClick={() => void open()}
      >
        {download ? "Download" : "Open file"}
      </Button>
      {error ? (
        <p role="alert" className="text-sm font-semibold text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
