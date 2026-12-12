"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"

import { openReportFileAction } from "../actions"
import { reportErrorMessage } from "../errors"

export const BLOCKED_TAB =
  "Your browser blocked the new tab. Allow pop-ups for this site and try again."

/**
 * The review drawer's file button: **Open file** puts a PDF in a new browser
 * tab, **Download** saves a Word file. Either way this tab stays as it is, so
 * the drawer keeps its ticks and note. The new tab is opened blank inside the
 * click, before the action is awaited (a tab opened after an await may be
 * blocked), then pointed at the signed URL with its `opener` cleared; a
 * failure closes it again. A Word file is an attachment, so navigating this
 * tab to it downloads without leaving the page.
 */
export function ReviewFileButton({
  reportId,
  download,
  fileName,
}: {
  reportId: string
  /** A Word file: an attachment, not a tab. */
  download: boolean
  fileName: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function open() {
    if (busy) return
    setError(null)
    let tab: Window | null = null
    if (!download) {
      tab = window.open("", "_blank")
      if (!tab) {
        setError(BLOCKED_TAB)
        return
      }
    }
    setBusy(true)
    try {
      const result = await openReportFileAction(reportId, download)
      if (!result.ok) {
        tab?.close()
        setError(reportErrorMessage(result.code))
        return
      }
      if (tab) {
        tab.opener = null
        tab.location.href = result.url
      } else {
        window.location.assign(result.url)
      }
    } catch {
      tab?.close()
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
