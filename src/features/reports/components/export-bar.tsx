"use client"

import { useEffect, useId, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { toast } from "@/components/ui/toast"
import { PENDING_STYLE } from "@/lib/pending-style"
import { cn } from "@/lib/utils"

import {
  EXPORT_FAILED_COPY,
  exportCapMessage,
  preparingCopy,
} from "../export-names"

// The ZIP ends with a 22-byte end record that starts with these four bytes
// (the archive carries no comment). A stream cut short, or one the server
// held back because recording failed, never has it.
const END_RECORD_BYTES = 22
const END_RECORD = [0x50, 0x4b, 0x05, 0x06]

/** Whether `blob` ends with the ZIP end record. */
export async function endsWholeZip(blob: Blob): Promise<boolean> {
  if (blob.size < END_RECORD_BYTES) return false
  const tail = new Uint8Array(
    await blob.slice(blob.size - END_RECORD_BYTES).arrayBuffer()
  )
  return END_RECORD.every((byte, index) => tail[index] === byte)
}

function save(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  link.rel = "noopener"
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/**
 * The export bar above the rows, at every width (EXPERIENCE.md › ZIP export):
 * "Select all <n> reports" (checked, mixed or clear), a live "<n> selected",
 * and Export Selected (.ZIP) with the cap message under it. The browser
 * fetches the whole ZIP, checks it arrived whole, then saves it: a plain
 * download couldn't report the busy state or the failure. A second click
 * while one export runs starts nothing.
 */
export function ExportBar({
  total,
  selectedIds,
  selectedBytes,
  maxBytes,
  zipName,
  onToggleAll,
  hidden,
}: {
  /** Every filtered row with a file, across pages. */
  total: number
  selectedIds: readonly string[]
  selectedBytes: number
  /** `EXPORT_MAX_BYTES`, from the server: the browser never reads the env. */
  maxBytes: number
  zipName: string
  onToggleAll: () => void
  /** The list is empty: the bar goes, unless an export is still running. */
  hidden: boolean
}) {
  // How many files the running export took; the selection may change under it.
  const [exporting, setExporting] = useState<number | null>(null)
  const busy = exporting !== null
  const running = useRef<AbortController | null>(null)
  // Leaving the page abandons the export: the request aborts, so the server
  // records nothing, and nothing is saved or toasted.
  useEffect(() => () => running.current?.abort(), [])
  const messageId = useId()
  const count = selectedIds.length
  const capMessage = exportCapMessage({ count, bytes: selectedBytes }, maxBytes)
  const blocked = count === 0 || capMessage !== null

  const allSelected = total > 0 && count === total
  const checked = allSelected ? true : count > 0 ? "indeterminate" : false

  async function exportSelected() {
    if (busy || blocked) return
    setExporting(count)
    const controller = new AbortController()
    running.current = controller
    try {
      const response = await fetch("/api/reports/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedIds }),
        cache: "no-store",
        signal: controller.signal,
      })
      if (!response.ok) throw new Error(`export: ${response.status}`)
      const blob = await response.blob()
      if (!(await endsWholeZip(blob))) throw new Error("export: cut short")
      if (controller.signal.aborted) return
      save(blob, zipName)
    } catch {
      if (!controller.signal.aborted) toast.error(EXPORT_FAILED_COPY)
    } finally {
      running.current = null
      if (!controller.signal.aborted) setExporting(null)
    }
  }

  return (
    <div
      hidden={hidden && !busy}
      className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-card px-3.5 py-2 shadow-card"
    >
      <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
        <Checkbox
          checked={checked}
          disabled={total === 0}
          onCheckedChange={onToggleAll}
        />
        Select all {total} reports
      </label>
      <p role="status" className="text-sm text-muted-foreground">
        {count} selected
      </p>
      <p role="status" className="sr-only">
        {busy ? preparingCopy(exporting) : ""}
      </p>
      <div className="ml-auto flex flex-col items-end gap-1">
        <Button
          type="button"
          className={cn("min-h-11", PENDING_STYLE)}
          aria-disabled={blocked || busy || undefined}
          aria-busy={busy || undefined}
          aria-describedby={capMessage ? messageId : undefined}
          onClick={() => void exportSelected()}
        >
          {busy ? preparingCopy(exporting) : "Export Selected (.ZIP)"}
        </Button>
        {capMessage ? (
          <p id={messageId} className="text-sm text-destructive">
            {capMessage}
          </p>
        ) : null}
      </div>
    </div>
  )
}
