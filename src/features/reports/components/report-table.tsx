"use client"

import { useState } from "react"
import Link from "next/link"

import { EmptyState } from "@/components/empty-state"
import { StatusBadge } from "@/components/status-badge"
import { buttonVariants } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { cn } from "@/lib/utils"

import { REPORT_BADGE } from "../report-status"
import {
  rowFocusTarget,
  type EmptyView,
  type ExportableFile,
  type ReportRow,
} from "../report-table"
import { dayAndTime } from "../report-window"
import { ExportBar } from "./export-bar"
import { ReportFileButton } from "./report-file-button"
import { ReportList } from "./report-list"
import { ReviewButton } from "./review-button"
import { ReviewDrawer } from "./review-drawer"

const CELL = "px-3 py-2 align-middle"
// The Name column stays put while the table scrolls sideways.
const STICKY = "sticky left-0 z-10 bg-card shadow-[1px_0_0_var(--border)]"
// Its background covers the left end of the focused row's outline, so the
// cell draws that end itself: left, top and bottom.
const STICKY_FOCUS =
  "group-focus-visible/row:shadow-[inset_2px_0_0_var(--ring),inset_0_2px_0_var(--ring),inset_0_-2px_0_var(--ring)]"

/**
 * The report table (EXPERIENCE.md › Report table): Name · Section ·
 * Positions · Status · File · Uploaded (PHT) · Review and Download. Focus is a roving
 * tabindex over the rows: Tab enters on one row, the up and down arrows (and
 * Home and End) move between rows, and Tab from a row reaches its Download.
 * Below `md` the same rows are a list (`ReportList`); between `md` and `lg`
 * the table scrolls sideways. CSS shows one of the two. Previous and Next are links, so a page
 * is a URL. `empty` replaces the table when there is nothing to list.
 */
export function ReportTable({
  rows,
  termText,
  page,
  pageCount,
  prevHref,
  nextHref,
  empty,
  files,
  scopeKey,
  maxBytes,
  zipName,
}: {
  rows: readonly ReportRow[]
  /** The shown semester, "1st semester 2026-2027". */
  termText: string
  page: number
  pageCount: number
  prevHref: string | null
  nextHref: string | null
  empty: EmptyView | null
  /** Every filtered row with a file, across pages: what select all takes. */
  files: readonly ExportableFile[]
  /** Changes with the year, semester, section or status: the selection
   *  clears. A page change leaves it alone. */
  scopeKey: string
  /** `EXPORT_MAX_BYTES`, from the server. */
  maxBytes: number
  /** The ZIP's file name for the shown semester. */
  zipName: string
}) {
  const [picked, setPicked] = useState<{
    scope: string
    ids: ReadonlySet<string>
  }>({ scope: scopeKey, ids: new Set() })
  // A new scope (year, semester, section or status) starts an empty
  // selection, and going back doesn't bring the old one back.
  if (picked.scope !== scopeKey) {
    setPicked({ scope: scopeKey, ids: new Set() })
  } else if (
    [...picked.ids].some((id) => !files.some((file) => file.reportId === id))
  ) {
    // A row that left the list (a refresh) leaves the selection for good:
    // it doesn't come back ticked when it returns.
    setPicked({
      scope: scopeKey,
      ids: new Set(
        [...picked.ids].filter((id) =>
          files.some((file) => file.reportId === id)
        )
      ),
    })
  }
  const selectedFiles = files.filter(
    (file) => picked.scope === scopeKey && picked.ids.has(file.reportId)
  )
  const selectedIds = selectedFiles.map((file) => file.reportId)
  const selectedBytes = selectedFiles.reduce(
    (sum, file) => sum + file.fileSize,
    0
  )
  const selected = new Set(selectedIds)

  function toggle(reportId: string) {
    const next = new Set(selected)
    if (!next.delete(reportId)) next.add(reportId)
    setPicked({ scope: scopeKey, ids: next })
  }

  function toggleAll() {
    setPicked({
      scope: scopeKey,
      ids:
        files.length > 0 && selected.size === files.length
          ? new Set()
          : new Set(files.map((file) => file.reportId)),
    })
  }

  const [stopKey, setStopKey] = useState<string | null>(null)
  const [refs] = useState(() => new Map<number, HTMLTableRowElement>())

  // The drawer sits in the same place whether or not there are rows, so a
  // refresh that empties the list never remounts it (and loses its ticks).
  const emptyNode = empty ? (
    <EmptyState title={empty.title}>
      <Link
        href={empty.href}
        className={cn(buttonVariants({ variant: "outline" }), "mt-2 min-h-11")}
      >
        {empty.actionLabel}
      </Link>
    </EmptyState>
  ) : null

  function onKeyDown(
    event: React.KeyboardEvent<HTMLTableRowElement>,
    i: number
  ) {
    if (event.target !== event.currentTarget) return
    if (event.key === " ") {
      // Space never scrolls the page from a row; on a row with a file it
      // ticks the row, and focus stays.
      event.preventDefault()
      const reportId = rows[i]?.reportId
      if (reportId && rows[i]?.fileName) toggle(reportId)
      return
    }
    const target = rowFocusTarget(event.key, i, rows.length - 1)
    if (target === null) return
    event.preventDefault()
    refs.get(target)?.focus()
  }

  // The row that remembers the tab stop; the first row when it left the page.
  const activeKey = rows.some((r) => r.key === stopKey) ? stopKey : rows[0]?.key

  const content = (
    <>
      {/* `relative` keeps the sr-only column label inside this scroller; without
          it the label widens the whole page on a narrow screen. */}
      <div className="relative hidden overflow-x-auto rounded-lg bg-card shadow-card md:block">
        <table className="w-full min-w-[56rem] border-collapse text-left text-sm">
          <caption className="sr-only">Reports</caption>
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th scope="col" className={cn(CELL, STICKY, "font-medium")}>
                Name
              </th>
              <th scope="col" className={cn(CELL, "font-medium")}>
                Section
              </th>
              <th scope="col" className={cn(CELL, "font-medium")}>
                Positions
              </th>
              <th scope="col" className={cn(CELL, "font-medium")}>
                Status
              </th>
              <th scope="col" className={cn(CELL, "font-medium")}>
                File
              </th>
              <th scope="col" className={cn(CELL, "font-medium")}>
                Uploaded (PHT)
              </th>
              <th scope="col" className={cn(CELL, "font-medium")}>
                <span className="sr-only">Review and download</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const badge = REPORT_BADGE[row.status]
              return (
                <tr
                  key={row.key}
                  ref={(node) => {
                    if (node) refs.set(index, node)
                    else refs.delete(index)
                  }}
                  tabIndex={row.key === activeKey ? 0 : -1}
                  onFocus={(event) => {
                    if (event.target === event.currentTarget)
                      setStopKey(row.key)
                  }}
                  onKeyDown={(event) => onKeyDown(event, index)}
                  className="group/row border-b border-border last:border-b-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                >
                  <th
                    scope="row"
                    className={cn(
                      CELL,
                      STICKY,
                      STICKY_FOCUS,
                      "font-semibold whitespace-nowrap"
                    )}
                  >
                    <span className="flex items-center gap-2">
                      {row.reportId && row.fileName ? (
                        <Checkbox
                          checked={selected.has(row.reportId)}
                          tabIndex={-1}
                          aria-label={`Select ${row.name}'s report`}
                          onCheckedChange={() => toggle(row.reportId!)}
                        />
                      ) : (
                        <span aria-hidden className="size-4 shrink-0" />
                      )}
                      {row.name}
                    </span>
                  </th>
                  <td className={CELL}>{row.section}</td>
                  <td className={CELL}>{row.positions}</td>
                  <td className={CELL}>
                    <StatusBadge family={badge.family} label={badge.label} />
                  </td>
                  <td
                    className={cn(
                      CELL,
                      "max-w-[210px] truncate whitespace-nowrap"
                    )}
                    title={row.fileName ?? undefined}
                  >
                    {row.fileName ?? (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className={cn(CELL, "whitespace-nowrap")}>
                    {row.uploadedAt ? (
                      dayAndTime(row.uploadedAt)
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className={cn(CELL, "text-right")}>
                    <div className="flex items-start justify-end gap-2">
                      <ReviewButton row={row} />
                      {row.reportId && row.fileName ? (
                        <ReportFileButton
                          reportId={row.reportId}
                          download
                          fileName={row.fileName}
                        />
                      ) : null}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="md:hidden">
        <ReportList rows={rows} selected={selected} onToggle={toggle} />
      </div>
    </>
  )

  return (
    <div>
      {/* One place, outside the empty state, so a running export keeps its
          busy state when the list empties. */}
      <ExportBar
        total={files.length}
        selectedIds={selectedIds}
        selectedBytes={selectedBytes}
        maxBytes={maxBytes}
        zipName={zipName}
        onToggleAll={toggleAll}
        hidden={emptyNode !== null}
      />
      {emptyNode ?? content}
      <ReviewDrawer rows={rows} termText={termText} />
      {!emptyNode && pageCount > 1 ? (
        <nav
          aria-label="Report pages"
          className="mt-4 flex items-center justify-center gap-4"
        >
          <PagerLink href={prevHref} label="Previous" />
          <span className="text-sm text-muted-foreground">
            Page {page} of {pageCount}
          </span>
          <PagerLink href={nextHref} label="Next" />
        </nav>
      ) : null}
    </div>
  )
}

function PagerLink({ href, label }: { href: string | null; label: string }) {
  if (!href) {
    return (
      <span
        aria-disabled="true"
        className={cn(
          buttonVariants({ variant: "outline" }),
          "min-h-11 cursor-not-allowed opacity-50"
        )}
      >
        {label}
      </span>
    )
  }
  return (
    <Link
      href={href}
      className={cn(buttonVariants({ variant: "outline" }), "min-h-11")}
    >
      {label}
    </Link>
  )
}
