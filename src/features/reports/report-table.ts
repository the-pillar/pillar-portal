import { SEMESTERS, termLabel, type Semester } from "./terms"
import type { CardStatus } from "./report-status"

// The admin report table's pure half (Story 6.4): the URL's filters, the rows
// composed from RLS-gated reads, the chip counts, the page. No I/O, so a
// client component can import it.

export const PAGE_SIZE = 50

/** The status chips, in order. */
export const STATUS_FILTERS = [
  "all",
  "not_submitted",
  "submitted",
  "needs_revision",
  "accepted",
] as const
export type StatusFilter = (typeof STATUS_FILTERS)[number]

/** The Section filter's value for members with no section. */
export const EDITORIAL_BOARD = "editorial_board"
export const EDITORIAL_BOARD_LABEL = "Editorial Board"
export const ALL_SECTIONS = "all"

export type TermOption = {
  id: string
  academicYear: string
  semester: Semester
  isCurrent: boolean
}

export type ReportFilters = {
  term: TermOption
  /** `all`, a desk id, or `editorial_board`. */
  section: string
  status: StatusFilter
  page: number
}

type Params = Record<string, string | string[] | undefined>

function first(params: Params, key: string): string | undefined {
  const value = params[key]
  return Array.isArray(value) ? value[0] : value
}

/**
 * The filters from the URL. Each unknown value falls back to its default:
 * the current term, all sections, all statuses, page 1. A year and semester
 * with no term between them fall back to the current term together. Null
 * only when there is no term at all.
 */
export function parseFilters(
  params: Params,
  terms: readonly TermOption[],
  deskIds: readonly string[]
): ReportFilters | null {
  const current = terms.find((term) => term.isCurrent) ?? terms[0]
  if (!current) return null

  const year = first(params, "year")
  const semester = first(params, "semester")
  const asked =
    year !== undefined &&
    semester !== undefined &&
    SEMESTERS.includes(semester as Semester)
      ? terms.find(
          (term) => term.academicYear === year && term.semester === semester
        )
      : undefined

  const section = first(params, "section")
  const status = first(params, "status")
  const page = Number(first(params, "page"))
  return {
    term: asked ?? current,
    section:
      section !== undefined &&
      (section === EDITORIAL_BOARD || deskIds.includes(section))
        ? section
        : ALL_SECTIONS,
    status: STATUS_FILTERS.includes(status as StatusFilter)
      ? (status as StatusFilter)
      : "all",
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  }
}

/** A `/admin/reports` URL for `filters`, leaving every default out. */
export function reportsHref(
  filters: Pick<ReportFilters, "term" | "section" | "status" | "page">,
  current: TermOption | null
): string {
  const query = new URLSearchParams()
  if (!current || filters.term.id !== current.id) {
    query.set("year", filters.term.academicYear)
    query.set("semester", filters.term.semester)
  }
  if (filters.section !== ALL_SECTIONS) query.set("section", filters.section)
  if (filters.status !== "all") query.set("status", filters.status)
  if (filters.page > 1) query.set("page", String(filters.page))
  const text = query.toString()
  return text ? `/admin/reports?${text}` : "/admin/reports"
}

/** One report as read, with its member's name and its snapshot. */
export type ReportRecord = {
  id: string
  memberId: string
  memberName: string
  status: Exclude<CardStatus, "not_submitted">
  fileName: string
  fileMime: string
  /** Bytes, for the export's cap. */
  fileSize: number
  fileVersion: number
  fileUploadedAt: string
  deskId: string | null
  positionIds: readonly string[]
}

/** An active member, from `member_directory`. */
export type DirectoryMember = {
  id: string
  name: string
  /** Primary first. */
  positions: readonly { position: string; deskId: string | null }[]
}

export type TableReference = {
  desks: readonly { id: string; name: string }[]
  /** Position id to its `report_title`. */
  positionTitles: ReadonlyMap<string, string>
}

export type ReportRow = {
  /** Unique among the rows: the report's id, or the member's. */
  key: string
  /** Null on a Not submitted row. */
  reportId: string | null
  name: string
  deskId: string | null
  section: string
  positions: string
  status: CardStatus
  fileName: string | null
  fileMime: string | null
  /** Bytes; null on a Not submitted row. */
  fileSize: number | null
  /** Null on a Not submitted row. */
  fileVersion: number | null
  uploadedAt: string | null
  /** `report_review_capabilities`: the database offers Accept. */
  canAccept: boolean
  /** The database offers Send back. */
  canSendBack: boolean
}

/**
 * Every report of the term, filed under its snapshot section and positions
 * (deactivated members included, by name), plus one Not submitted row per
 * active member with no report, under their current primary section and
 * positions. Sorted by name.
 */
export function buildRows(
  reports: readonly ReportRecord[],
  members: readonly DirectoryMember[],
  reference: TableReference
): ReportRow[] {
  const deskName = new Map(reference.desks.map((desk) => [desk.id, desk.name]))
  const sectionOf = (deskId: string | null) =>
    (deskId !== null ? deskName.get(deskId) : undefined) ??
    EDITORIAL_BOARD_LABEL
  const titles = (ids: readonly string[]) =>
    ids
      .flatMap((id) => {
        const title = reference.positionTitles.get(id)
        return title === undefined ? [] : [title]
      })
      .join(", ")

  const submitted = new Set(reports.map((report) => report.memberId))
  const rows: ReportRow[] = [
    ...reports.map((report): ReportRow => ({
      key: report.id,
      reportId: report.id,
      name: report.memberName,
      deskId: report.deskId,
      section: sectionOf(report.deskId),
      positions: titles(report.positionIds),
      status: report.status,
      fileName: report.fileName,
      fileMime: report.fileMime,
      fileSize: report.fileSize,
      fileVersion: report.fileVersion,
      uploadedAt: report.fileUploadedAt,
      canAccept: false,
      canSendBack: false,
    })),
    ...members
      .filter((member) => !submitted.has(member.id))
      .map((member): ReportRow => {
        const deskId = member.positions[0]?.deskId ?? null
        return {
          key: member.id,
          reportId: null,
          name: member.name,
          deskId,
          section: sectionOf(deskId),
          positions: titles(member.positions.map((p) => p.position)),
          status: "not_submitted",
          fileName: null,
          fileMime: null,
          fileSize: null,
          fileVersion: null,
          uploadedAt: null,
          canAccept: false,
          canSendBack: false,
        }
      }),
  ]
  return rows.sort(
    (a, b) =>
      a.name.localeCompare(b.name) ||
      (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  )
}

/** The rows in one section (`all` keeps every row). */
export function inSection(
  rows: readonly ReportRow[],
  section: string
): ReportRow[] {
  if (section === ALL_SECTIONS) return [...rows]
  return rows.filter((row) =>
    section === EDITORIAL_BOARD ? row.deskId === null : row.deskId === section
  )
}

/** Chip counts for rows already narrowed to the term and section. */
export function countByStatus(
  rows: readonly ReportRow[]
): Record<StatusFilter, number> {
  const counts: Record<StatusFilter, number> = {
    all: rows.length,
    not_submitted: 0,
    submitted: 0,
    needs_revision: 0,
    accepted: 0,
  }
  for (const row of rows) counts[row.status] += 1
  return counts
}

export function filterByStatus(
  rows: readonly ReportRow[],
  status: StatusFilter
): ReportRow[] {
  return status === "all" ? [...rows] : rows.filter((r) => r.status === status)
}

export type PageOfRows = {
  rows: ReportRow[]
  page: number
  pageCount: number
  total: number
}

/** One page of 50; a page past the end clamps to the last. */
export function paginate(rows: readonly ReportRow[], page: number): PageOfRows {
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const shown = Math.min(Math.max(1, page), pageCount)
  return {
    rows: rows.slice((shown - 1) * PAGE_SIZE, shown * PAGE_SIZE),
    page: shown,
    pageCount,
    total: rows.length,
  }
}

/** A filtered row that has a file: what Export Selected may take. */
export type ExportableFile = { reportId: string; fileSize: number }

/** Every row with a file, whatever the page. */
export function exportableFiles(rows: readonly ReportRow[]): ExportableFile[] {
  return rows.flatMap((row) =>
    row.reportId !== null && row.fileName !== null && row.fileSize !== null
      ? [{ reportId: row.reportId, fileSize: row.fileSize }]
      : []
  )
}

export type TableView = {
  counts: Record<StatusFilter, number>
  page: PageOfRows
  /** Every filtered row with a file, across pages (select all). */
  files: ExportableFile[]
  /** The term has no report at all (rows are all Not submitted). */
  noReports: boolean
}

/** Everything the table shows for `filters`, from the term's rows. */
export function viewRows(
  allRows: readonly ReportRow[],
  filters: Pick<ReportFilters, "section" | "status" | "page">
): TableView {
  const narrowed = inSection(allRows, filters.section)
  const filtered = filterByStatus(narrowed, filters.status)
  return {
    counts: countByStatus(narrowed),
    page: paginate(filtered, filters.page),
    files: exportableFiles(filtered),
    noReports: allRows.every((row) => row.status === "not_submitted"),
  }
}

export type ReviewCapability = { canAccept: boolean; canSendBack: boolean }

/**
 * `rows` with the database's word on Review (`report_review_capabilities`),
 * looked up by report id. A row the map doesn't name offers nothing.
 */
export function withReviewCapabilities(
  rows: readonly ReportRow[],
  capabilities: ReadonlyMap<string, ReviewCapability>
): ReportRow[] {
  return rows.map((row) => {
    const capability = row.reportId ? capabilities.get(row.reportId) : undefined
    return {
      ...row,
      canAccept: capability?.canAccept === true,
      canSendBack: capability?.canSendBack === true,
    }
  })
}

export type EarlierWaiting = { label: string; count: number; href: string }

/**
 * One line per earlier semester with Submitted reports waiting (oldest
 * first), counted from `submitted` reports' terms: "2nd semester 2025-2026"
 * with its link, filtered to Submitted. "Earlier" than the shown term means
 * a smaller school year, or the same year's 1st semester before the 2nd.
 */
export function earlierWaiting(
  submitted: readonly TermOption[],
  shown: TermOption,
  current: TermOption | null
): EarlierWaiting[] {
  const rank = (term: TermOption) =>
    `${term.academicYear}|${SEMESTERS.indexOf(term.semester)}`
  const byTerm = new Map<string, { term: TermOption; count: number }>()
  for (const term of submitted) {
    if (rank(term) >= rank(shown)) continue
    const entry = byTerm.get(term.id)
    if (entry) entry.count += 1
    else byTerm.set(term.id, { term, count: 1 })
  }
  return [...byTerm.values()]
    .sort((a, b) => (rank(a.term) < rank(b.term) ? -1 : 1))
    .map(({ term, count }) => ({
      label: termLabel(term),
      count,
      href: reportsHref(
        { term, section: ALL_SECTIONS, status: "submitted", page: 1 },
        current
      ),
    }))
}

/** "1 report from <semester> is waiting for review." */
export function waitingLine(entry: Pick<EarlierWaiting, "label" | "count">) {
  return entry.count === 1
    ? `1 report from ${entry.label} is waiting for review.`
    : `${entry.count} reports from ${entry.label} are waiting for review.`
}

/**
 * Where focus goes from table row `index` on a key (arrows, Home, End), or
 * null for any other key.
 */
export function rowFocusTarget(
  key: string,
  index: number,
  last: number
): number | null {
  switch (key) {
    case "ArrowDown":
      return Math.min(index + 1, last)
    case "ArrowUp":
      return Math.max(index - 1, 0)
    case "Home":
      return 0
    case "End":
      return last
    default:
      return null
  }
}

/**
 * The term to show after the academic year or the semester changes: the
 * requested pair if it exists, else that year's newest semester (`terms` are
 * newest first), else null.
 */
export function pickTerm(
  terms: readonly TermOption[],
  year: string,
  semester: Semester
): TermOption | null {
  return (
    terms.find((t) => t.academicYear === year && t.semester === semester) ??
    terms.find((t) => t.academicYear === year) ??
    null
  )
}

export type EmptyView = { title: string; actionLabel: string; href: string }

/**
 * The empty state for a table with nothing to list (EXPERIENCE.md › No
 * reports yet): a term with no report at all, under any status but Not
 * submitted, points at the Not submitted filter; any other empty result
 * offers Show all. Null while there are rows to show.
 */
export function emptyView(
  view: TableView,
  filters: Pick<ReportFilters, "term" | "section" | "status">,
  termText: string,
  current: TermOption | null
): EmptyView | null {
  if (view.noReports && filters.status !== "not_submitted") {
    return {
      title: `No reports submitted for ${termText} yet.`,
      actionLabel: "Show not submitted",
      href: reportsHref(
        { ...filters, status: "not_submitted", page: 1 },
        current
      ),
    }
  }
  if (view.page.total > 0) return null
  return {
    title: "No reports match these filters.",
    actionLabel: "Show all",
    href: reportsHref(
      { term: filters.term, section: ALL_SECTIONS, status: "all", page: 1 },
      current
    ),
  }
}
