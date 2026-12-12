"use client"

import { Button } from "@/components/ui/button"

import type { ReportRow } from "../report-table"
import { openReview } from "../review-url"

/**
 * **Review** on a report row, only while the database offers the viewer
 * Accept or Send back (`report_review_capabilities`). It sets the URL; the
 * drawer opens from that.
 */
export function ReviewButton({ row }: { row: ReportRow }) {
  const reportId = row.reportId
  if (reportId === null || !(row.canAccept || row.canSendBack)) return null
  return (
    <Button
      type="button"
      variant="outline"
      className="min-h-11"
      data-review-for={reportId}
      aria-label={`Review ${row.name}'s report`}
      onClick={() => openReview(reportId)}
    >
      Review
    </Button>
  )
}
