import "server-only"

import { createClient } from "@/lib/supabase/server"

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
