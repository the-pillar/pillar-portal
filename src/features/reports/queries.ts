import "server-only"

import { cache } from "react"

import { createClient } from "@/lib/supabase/server"

import {
  earlierWaiting,
  type DirectoryMember,
  type EarlierWaiting,
  type ReportRecord,
  type ReviewCapability,
  type TableReference,
  type TermOption,
} from "./report-table"
import type { Semester } from "./terms"

export type CurrentTerm = {
  id: string
  academicYear: string
  semester: Semester
  /** ISO instants, or null while the window is unset. */
  opensAt: string | null
  closesAt: string | null
}

/**
 * The current semester, or null before one is started. RLS lets active
 * members read `terms`; a failed read throws, so an outage never looks like
 * "no semester".
 */
export async function getCurrentTerm(): Promise<CurrentTerm | null> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("terms")
    .select("id, academic_year, semester, opens_at, closes_at")
    .eq("is_current", true)
    .maybeSingle()
  if (error) throw new Error(`getCurrentTerm: ${error.message}`)
  if (!data) return null
  return {
    id: data.id,
    academicYear: data.academic_year,
    semester: data.semester,
    opensAt: data.opens_at,
    closesAt: data.closes_at,
  }
}

export type ReportStatus = "submitted" | "accepted" | "needs_revision"

/** One of the member's reports, as the card shows it. */
export type ReportItem = {
  id: string
  semester: Semester
  academicYear: string
  isCurrentTerm: boolean
  status: ReportStatus
  fileName: string
  fileMime: string
  fileVersion: number
  fileUploadedAt: string
  /** The reviewer's note while the report needs revision. */
  note: { text: string; byName: string; at: string } | null
  /** `report_capabilities`: the database offers Replace file. */
  canReplace: boolean
}

export type ReportSlotData = {
  term: CurrentTerm | null
  /** The current term's report, if the member has one. */
  current: ReportItem | null
  /** Earlier terms' reports still in needs_revision (AD-20). */
  earlier: ReportItem[]
  /** `can_create_report`: the database offers the first upload. */
  canCreate: boolean
  /** Any shown report needs revision: What's mine pins the slot. */
  needsRevision: boolean
}

const FORMER_MEMBER = "Former member"

/**
 * The member's report slot (AD-20): the current term's report plus every
 * earlier report still needing revision, each with the database's word on
 * Replace file (`report_capabilities`) and the reviewer's name. RLS lets
 * admins read every report, so the member id is part of the query. A failed
 * read throws, so an outage never looks like "not submitted".
 */
export async function getReportSlot(memberId: string): Promise<ReportSlotData> {
  const term = await getCurrentTerm()
  const supabase = await createClient()

  const [rowsResult, canCreate] = await Promise.all([
    supabase
      .from("accomplishment_reports")
      .select(
        "id, term_id, status, file_name, file_mime, file_version, file_uploaded_at, revision_note, revision_note_by, revision_note_at, terms(academic_year, semester)"
      )
      .eq("member_id", memberId)
      .or(
        term
          ? `term_id.eq.${term.id},status.eq.needs_revision`
          : "status.eq.needs_revision"
      ),
    canCreateReport(),
  ])
  if (rowsResult.error) {
    throw new Error(`getReportSlot: ${rowsResult.error.message}`, {
      cause: rowsResult.error,
    })
  }
  const rows = rowsResult.data ?? []

  const ids = rows.map((row) => row.id)
  const authorIds = [
    ...new Set(
      rows.flatMap((row) =>
        row.revision_note_by !== null ? [row.revision_note_by] : []
      )
    ),
  ]
  const [capabilities, authors] = await Promise.all([
    ids.length > 0
      ? supabase.rpc("report_capabilities", { ids })
      : Promise.resolve({ data: [], error: null }),
    authorIds.length > 0
      ? supabase.from("member_directory").select("id, name").in("id", authorIds)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (capabilities.error) {
    throw new Error(`getReportSlot: ${capabilities.error.message}`, {
      cause: capabilities.error,
    })
  }
  if (authors.error) {
    throw new Error(`getReportSlot: ${authors.error.message}`, {
      cause: authors.error,
    })
  }
  const canReplace = new Map(
    (capabilities.data ?? []).map((row) => [row.report_id, row.can_replace])
  )
  const nameById = new Map(
    (authors.data ?? []).flatMap((row) =>
      row.id !== null && row.name !== null ? [[row.id, row.name] as const] : []
    )
  )

  const items = rows.flatMap((row): ReportItem[] => {
    if (!row.terms) return []
    return [
      {
        id: row.id,
        semester: row.terms.semester,
        academicYear: row.terms.academic_year,
        isCurrentTerm: term !== null && row.term_id === term.id,
        status: row.status,
        fileName: row.file_name,
        fileMime: row.file_mime,
        fileVersion: row.file_version,
        fileUploadedAt: row.file_uploaded_at,
        note:
          row.revision_note !== null && row.revision_note_at !== null
            ? {
                text: row.revision_note,
                byName:
                  (row.revision_note_by !== null
                    ? nameById.get(row.revision_note_by)
                    : undefined) ?? FORMER_MEMBER,
                at: row.revision_note_at,
              }
            : null,
        canReplace: canReplace.get(row.id) === true,
      },
    ]
  })

  const earlier = items
    .filter((item) => !item.isCurrentTerm && item.status === "needs_revision")
    .sort((a, b) => b.fileUploadedAt.localeCompare(a.fileUploadedAt))
  const current = items.find((item) => item.isCurrentTerm) ?? null
  return {
    term,
    current,
    earlier,
    canCreate,
    needsRevision: current?.status === "needs_revision" || earlier.length > 0,
  }
}

/** Whether the database offers the uploader to this member right now
 *  (`can_create_report`): an open window and no report this term. */
export async function canCreateReport(): Promise<boolean> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("can_create_report")
  if (error) {
    throw new Error(`canCreateReport: ${error.message}`, { cause: error })
  }
  return data === true
}

// PostgREST returns at most this many rows; a read that fills it may have
// been cut short, so the table throws rather than show a short list.
const ROW_LIMIT = 1000

function cutShort(rows: readonly unknown[] | null, what: string) {
  if ((rows?.length ?? 0) >= ROW_LIMIT) {
    throw new Error(
      `${what}: ${ROW_LIMIT} rows or more, so the read may be cut short`
    )
  }
}

/** Every semester, newest first. A failed read throws. */
export async function getTerms(): Promise<TermOption[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("terms")
    .select("id, academic_year, semester, is_current")
    .order("academic_year", { ascending: false })
    .order("semester", { ascending: false })
  if (error) throw new Error(`getTerms: ${error.message}`, { cause: error })
  return (data ?? []).map((row) => ({
    id: row.id,
    academicYear: row.academic_year,
    semester: row.semester,
    isCurrent: row.is_current,
  }))
}

/**
 * The semesters before the shown one that still have reports Submitted and
 * waiting for this admin (not their own), one entry each, oldest first, each
 * linking to that semester filtered to Submitted. RLS lets admins read every
 * report; a failed read throws.
 */
export async function getEarlierReportsWaiting(
  shown: TermOption,
  current: TermOption | null,
  viewerId: string
): Promise<EarlierWaiting[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("accomplishment_reports")
    .select("terms(id, academic_year, semester, is_current)")
    .eq("status", "submitted")
    .neq("member_id", viewerId)
  if (error) {
    throw new Error(`getEarlierReportsWaiting: ${error.message}`, {
      cause: error,
    })
  }
  cutShort(data, "getEarlierReportsWaiting")
  const terms = (data ?? []).flatMap((row) =>
    row.terms
      ? [
          {
            id: row.terms.id,
            academicYear: row.terms.academic_year,
            semester: row.terms.semester,
            isCurrent: row.terms.is_current,
          },
        ]
      : []
  )
  return earlierWaiting(terms, shown, current)
}

export type ReportTableData = {
  reports: ReportRecord[]
  members: DirectoryMember[]
}

type DirectoryPosition = {
  position?: unknown
  desk_id?: unknown
}

/** The sections and position titles the table names things with. */
export async function getTableReference(): Promise<TableReference> {
  const supabase = await createClient()
  const [desks, positions] = await Promise.all([
    supabase.from("desks").select("id, name").order("sort_order"),
    supabase.from("positions").select("id, report_title"),
  ])
  if (desks.error || positions.error) {
    const error = desks.error ?? positions.error
    throw new Error(`getTableReference: ${error?.message}`, { cause: error })
  }
  return {
    desks: desks.data ?? [],
    positionTitles: new Map(
      (positions.data ?? []).map((row) => [row.id, row.report_title])
    ),
  }
}

/**
 * What the report table is composed from, for one term: its reports (with
 * each member's name, deactivated members included) and the active members.
 * RLS gates every read. A failed read, or one that fills the 1,000-row cap,
 * throws.
 */
export async function getReportTableData(
  termId: string
): Promise<ReportTableData> {
  const supabase = await createClient()
  const [reports, members] = await Promise.all([
    supabase
      .from("accomplishment_reports")
      .select(
        "id, member_id, status, file_name, file_mime, file_size, file_version, file_uploaded_at, desk_id, position_ids, members!accomplishment_reports_member_id_fkey(name)"
      )
      .eq("term_id", termId),
    supabase.from("member_directory").select("id, name, positions"),
  ])
  for (const [what, result] of [
    ["reports", reports],
    ["members", members],
  ] as const) {
    if (result.error) {
      throw new Error(`getReportTableData: ${what}: ${result.error.message}`, {
        cause: result.error,
      })
    }
    cutShort(result.data, `getReportTableData ${what}`)
  }

  return {
    reports: (reports.data ?? []).map((row) => ({
      id: row.id,
      memberId: row.member_id,
      memberName: row.members?.name ?? FORMER_MEMBER,
      status: row.status,
      fileName: row.file_name,
      fileMime: row.file_mime,
      fileSize: row.file_size,
      fileVersion: row.file_version,
      fileUploadedAt: row.file_uploaded_at,
      deskId: row.desk_id,
      positionIds: row.position_ids,
    })),
    members: (members.data ?? []).flatMap((row) =>
      row.id !== null && row.name !== null
        ? [
            {
              id: row.id,
              name: row.name,
              positions: (Array.isArray(row.positions)
                ? (row.positions as DirectoryPosition[])
                : []
              ).flatMap((entry) =>
                typeof entry.position === "string"
                  ? [
                      {
                        position: entry.position,
                        deskId:
                          typeof entry.desk_id === "string"
                            ? entry.desk_id
                            : null,
                      },
                    ]
                  : []
              ),
            },
          ]
        : []
    ),
  }
}

/**
 * What the viewer may do with each of these reports
 * (`report_review_capabilities`), by report id. A failed read throws.
 */
export async function getReviewCapabilities(
  ids: readonly string[]
): Promise<Map<string, ReviewCapability>> {
  if (ids.length === 0) return new Map()
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("report_review_capabilities", {
    ids: [...ids],
  })
  if (error) {
    throw new Error(`getReviewCapabilities: ${error.message}`, { cause: error })
  }
  return new Map(
    (data ?? []).map((row) => [
      row.report_id,
      { canAccept: row.can_accept, canSendBack: row.can_send_back },
    ])
  )
}

/**
 * Reports waiting for this viewer's review, across every semester
 * (`count_reports_to_review`): the database counts Submitted reports other
 * than their own for a top editor, and 0 for anyone else. A failed read
 * throws.
 */
export async function countReportsToReviewForViewer(): Promise<number> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("count_reports_to_review")
  if (error) {
    throw new Error(`countReportsToReviewForViewer: ${error.message}`, {
      cause: error,
    })
  }
  return data ?? 0
}

export type ReportStorage = {
  usedBytes: number
  limitBytes: number
  storedReports: number
  averageBytes: number
}

/**
 * Report storage for an admin (`report_storage_status`): the bytes
 * `authorize_upload` counts against its limit, the limit, and the stored
 * reports' count and average size. Null for anyone else (the database returns
 * no row). Shared by the meter and the banner within one request; a failed
 * read throws.
 */
export const getReportStorage = cache(
  async (): Promise<ReportStorage | null> => {
    const supabase = await createClient()
    const { data, error } = await supabase.rpc("report_storage_status")
    if (error) {
      throw new Error(`getReportStorage: ${error.message}`, { cause: error })
    }
    const row = data?.[0]
    if (!row) return null
    return {
      usedBytes: Number(row.used_bytes),
      limitBytes: Number(row.limit_bytes),
      storedReports: Number(row.stored_reports),
      averageBytes: Number(row.average_bytes),
    }
  }
)
