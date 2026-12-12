import Link from "next/link"

import type { FilterChipData } from "@/components/filter-chips"
import { exportMaxBytes } from "@/lib/env.server"

import {
  getEarlierReportsWaiting,
  getReportTableData,
  getReviewCapabilities,
  getTableReference,
  getTerms,
} from "../queries"
import { REPORT_BADGE } from "../report-status"
import {
  buildRows,
  emptyView,
  EDITORIAL_BOARD,
  EDITORIAL_BOARD_LABEL,
  parseFilters,
  reportsHref,
  STATUS_FILTERS,
  viewRows,
  waitingLine,
  withReviewCapabilities,
} from "../report-table"
import { zipName } from "../export-names"
import { termLabel } from "../terms"
import { ReportFilterBar } from "./report-filters"
import { ReportTable } from "./report-table"

type Params = Record<string, string | string[] | undefined>

/**
 * Everything under the semester card on `/admin/reports`: the filters read
 * from the URL, the pointer lines for earlier semesters still waiting for
 * review, the Status chips and the table of the chosen term. Rows come from
 * RLS-gated reads and are composed in TypeScript, so counts and rows can't
 * disagree. A failed read throws to the admin error boundary.
 */
export async function ReportsTableSection({
  params,
  viewerId,
}: {
  params: Params
  viewerId: string
}) {
  const [terms, reference] = await Promise.all([
    getTerms(),
    getTableReference(),
  ])
  const current = terms.find((term) => term.isCurrent) ?? null
  const filters = parseFilters(
    params,
    terms,
    reference.desks.map((desk) => desk.id)
  )
  if (!filters) return null

  const [data, earlier] = await Promise.all([
    getReportTableData(filters.term.id),
    getEarlierReportsWaiting(filters.term, current, viewerId),
  ])
  const view = viewRows(
    buildRows(data.reports, data.members, reference),
    filters
  )
  const termText = termLabel(filters.term)
  const capabilities = await getReviewCapabilities(
    view.page.rows.flatMap((row) => (row.reportId ? [row.reportId] : []))
  )
  const rows = withReviewCapabilities(view.page.rows, capabilities)

  const chips: FilterChipData[] = STATUS_FILTERS.map((status) => ({
    value: status,
    label: status === "all" ? "All" : REPORT_BADGE[status].label,
    count: view.counts[status],
  }))
  const sections = [
    ...reference.desks.map((desk) => ({ value: desk.id, label: desk.name })),
    { value: EDITORIAL_BOARD, label: EDITORIAL_BOARD_LABEL },
  ]
  const page = view.page
  const here = { ...filters, page: page.page }

  return (
    <div className="mt-6 flex flex-col gap-4">
      <ReportFilterBar
        terms={terms}
        current={current}
        filters={filters}
        sections={sections}
        chips={chips}
      />
      {earlier.map((entry) => (
        <p key={entry.href} className="text-sm">
          <Link
            href={entry.href}
            className="rounded-sm text-navy underline underline-offset-4 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {waitingLine(entry)}
          </Link>
        </p>
      ))}
      <ReportTable
        rows={rows}
        termText={termText}
        page={page.page}
        pageCount={page.pageCount}
        prevHref={
          page.page > 1
            ? reportsHref({ ...here, page: page.page - 1 }, current)
            : null
        }
        nextHref={
          page.page < page.pageCount
            ? reportsHref({ ...here, page: page.page + 1 }, current)
            : null
        }
        empty={emptyView(view, filters, termText, current)}
        files={view.files}
        scopeKey={[filters.term.id, filters.section, filters.status].join("|")}
        maxBytes={exportMaxBytes}
        zipName={zipName(filters.term)}
      />
    </div>
  )
}
