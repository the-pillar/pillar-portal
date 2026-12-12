import { StatusBadge } from "@/components/status-badge"
import { Checkbox } from "@/components/ui/checkbox"

import { REPORT_BADGE } from "../report-status"
import type { ReportRow } from "../report-table"
import { dayAndTime } from "../report-window"
import { ReportFileButton } from "./report-file-button"
import { ReviewButton } from "./review-button"

/**
 * The report table's rows on a phone: one block per row, so the status, the
 * file and its Download show without scrolling sideways.
 */
export function ReportList({
  rows,
  selected,
  onToggle,
}: {
  rows: readonly ReportRow[]
  /** Report ids ticked for export. */
  selected: ReadonlySet<string>
  onToggle: (reportId: string) => void
}) {
  return (
    <ul
      aria-label="Reports"
      className="overflow-hidden rounded-lg bg-card shadow-card"
    >
      {rows.map((row) => {
        const badge = REPORT_BADGE[row.status]
        return (
          <li
            key={row.key}
            className="flex flex-col gap-1 border-b border-border px-3.5 py-3 last:border-b-0"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                {row.reportId && row.fileName ? (
                  <Checkbox
                    className="mt-1"
                    checked={selected.has(row.reportId)}
                    aria-label={`Select ${row.name}'s report`}
                    onCheckedChange={() => onToggle(row.reportId!)}
                  />
                ) : null}
                <p className="min-w-0 font-semibold break-words">{row.name}</p>
              </div>
              <span className="shrink-0">
                <StatusBadge family={badge.family} label={badge.label} />
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              {[row.section, row.positions].filter(Boolean).join(" · ")}
            </p>
            {row.reportId && row.fileName ? (
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 text-sm">
                  <p className="truncate" title={row.fileName}>
                    {row.fileName}
                  </p>
                  {row.uploadedAt ? (
                    <p className="text-muted-foreground">
                      {dayAndTime(row.uploadedAt)}
                    </p>
                  ) : null}
                </div>
                <div className="flex max-w-[50%] shrink-0 flex-wrap justify-end gap-2">
                  <ReviewButton row={row} />
                  <ReportFileButton
                    reportId={row.reportId}
                    download
                    fileName={row.fileName}
                  />
                </div>
              </div>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
