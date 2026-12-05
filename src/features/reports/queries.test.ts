import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { createClient, rpc, state } = vi.hoisted(() => {
  const state = {
    term: { data: null as unknown, error: null as unknown },
    reports: { data: [] as unknown[], error: null as unknown },
    authors: { data: [] as unknown[], error: null as unknown },
    or: "",
  }
  const rpc = vi.fn()
  const from = vi.fn((table: string) => {
    if (table === "terms") {
      return {
        select: () => ({
          eq: () => ({ maybeSingle: async () => state.term }),
        }),
      }
    }
    if (table === "accomplishment_reports") {
      return {
        select: () => ({
          eq: () => ({
            or: async (filter: string) => {
              state.or = filter
              return state.reports
            },
          }),
        }),
      }
    }
    return { select: () => ({ in: async () => state.authors }) }
  })
  return {
    createClient: vi.fn(async () => ({ from, rpc })),
    rpc,
    state,
  }
})

vi.mock("@/lib/supabase/server", () => ({ createClient }))

import { canCreateReport, getReportSlot } from "./queries"

const TERM_ROW = {
  id: "t2",
  academic_year: "2026-2027",
  semester: "2nd_sem",
  opens_at: "2026-12-01T00:00:00Z",
  closes_at: "2026-12-15T00:00:00Z",
}

function row(over: Record<string, unknown>) {
  return {
    id: "r",
    term_id: "t2",
    status: "submitted",
    file_name: "a.pdf",
    file_mime: "application/pdf",
    file_version: 1,
    file_uploaded_at: "2026-12-02T00:00:00Z",
    revision_note: null,
    revision_note_by: null,
    revision_note_at: null,
    terms: { academic_year: "2026-2027", semester: "2nd_sem" },
    ...over,
  }
}

beforeEach(() => {
  state.term = { data: TERM_ROW, error: null }
  state.reports = { data: [], error: null }
  state.authors = { data: [], error: null }
  rpc.mockImplementation(async (name: string) =>
    name === "can_create_report"
      ? { data: false, error: null }
      : { data: [], error: null }
  )
})

afterEach(() => vi.clearAllMocks())

describe("getReportSlot", () => {
  it("is empty with no report, and carries what can_create_report says", async () => {
    rpc.mockImplementation(async () => ({ data: true, error: null }))
    const slot = await getReportSlot("m")

    expect(slot).toMatchObject({
      current: null,
      earlier: [],
      canCreate: true,
      needsRevision: false,
    })
    expect(slot.term?.id).toBe("t2")
    expect(state.or).toBe("term_id.eq.t2,status.eq.needs_revision")
  })

  it("maps the current report with the database's word on Replace file", async () => {
    state.reports = { data: [row({})], error: null }
    rpc.mockImplementation(async (name: string) =>
      name === "report_capabilities"
        ? { data: [{ report_id: "r", can_replace: true }], error: null }
        : { data: false, error: null }
    )
    const slot = await getReportSlot("m")

    expect(rpc).toHaveBeenCalledWith("report_capabilities", { ids: ["r"] })
    expect(slot.current).toEqual({
      id: "r",
      semester: "2nd_sem",
      academicYear: "2026-2027",
      isCurrentTerm: true,
      status: "submitted",
      fileName: "a.pdf",
      fileMime: "application/pdf",
      fileVersion: 1,
      fileUploadedAt: "2026-12-02T00:00:00Z",
      note: null,
      canReplace: true,
    })
  })

  it("does not offer Replace file the database didn't", async () => {
    state.reports = { data: [row({})], error: null }
    expect((await getReportSlot("m")).current?.canReplace).toBe(false)
  })

  it("carries earlier needs-revision reports, newest first, with the note's author", async () => {
    state.reports = {
      data: [
        row({
          id: "old1",
          term_id: "t0",
          file_uploaded_at: "2026-05-01T00:00:00Z",
          status: "needs_revision",
        }),
        row({
          id: "old2",
          term_id: "t1",
          status: "needs_revision",
          file_uploaded_at: "2026-09-01T00:00:00Z",
          revision_note: "Add your signature.",
          revision_note_by: "e",
          revision_note_at: "2026-09-03T00:00:00Z",
        }),
        row({}),
      ],
      error: null,
    }
    state.authors = { data: [{ id: "e", name: "Mara Cruz" }], error: null }
    const slot = await getReportSlot("m")

    expect(slot.earlier.map((r) => r.id)).toEqual(["old2", "old1"])
    expect(slot.earlier[0].note).toEqual({
      text: "Add your signature.",
      byName: "Mara Cruz",
      at: "2026-09-03T00:00:00Z",
    })
    expect(slot.needsRevision).toBe(true)
  })

  it("names a departed author Former member, and pins a current needs-revision report", async () => {
    state.reports = {
      data: [
        row({
          status: "needs_revision",
          revision_note: "x",
          revision_note_by: "gone",
          revision_note_at: "2026-12-03T00:00:00Z",
        }),
      ],
      error: null,
    }
    const slot = await getReportSlot("m")

    expect(slot.current?.note?.byName).toBe("Former member")
    expect(slot.earlier).toEqual([])
    expect(slot.needsRevision).toBe(true)
  })

  it("asks only for needs-revision reports before a semester exists", async () => {
    state.term = { data: null, error: null }
    const slot = await getReportSlot("m")

    expect(slot.term).toBeNull()
    expect(state.or).toBe("status.eq.needs_revision")
  })

  it("throws on a failed read", async () => {
    state.reports = { data: [], error: { message: "down" } }
    await expect(getReportSlot("m")).rejects.toThrow("getReportSlot")
    state.reports = { data: [row({})], error: null }
    rpc.mockImplementation(async (name: string) =>
      name === "report_capabilities"
        ? { data: null, error: { message: "down" } }
        : { data: false, error: null }
    )
    await expect(getReportSlot("m")).rejects.toThrow("getReportSlot")
  })
})

describe("canCreateReport", () => {
  it("is what can_create_report says, and throws on an error", async () => {
    rpc.mockResolvedValue({ data: true, error: null })
    expect(await canCreateReport()).toBe(true)
    expect(rpc).toHaveBeenCalledWith("can_create_report")
    rpc.mockResolvedValue({ data: false, error: null })
    expect(await canCreateReport()).toBe(false)
    rpc.mockResolvedValue({ data: null, error: { message: "down" } })
    await expect(canCreateReport()).rejects.toThrow("canCreateReport")
  })
})
