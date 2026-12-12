import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Result = { data: unknown; error: unknown }

const { createClient, rpc, results, calls } = vi.hoisted(() => {
  const results: Record<string, { data: unknown; error: unknown }> = {}
  const calls: { table: string; filters: [string, ...unknown[]][] }[] = []
  // A query builder that records its filters and resolves to the table's result.
  const from = vi.fn((table: string) => {
    const call = { table, filters: [] as [string, ...unknown[]][] }
    calls.push(call)
    const builder: Record<string, unknown> = {
      then: (resolve: (value: unknown) => unknown) =>
        resolve(results[table] ?? { data: [], error: null }),
    }
    for (const method of ["select", "eq", "neq", "order"]) {
      builder[method] = (...args: unknown[]) => {
        call.filters.push([method, ...args])
        return builder
      }
    }
    return builder
  })
  const rpc = vi.fn()
  return {
    createClient: vi.fn(async () => ({ from, rpc })),
    rpc,
    results,
    calls,
  }
})

vi.mock("@/lib/supabase/server", () => ({ createClient }))
vi.mock("server-only", () => ({}))

import {
  countReportsToReviewForViewer,
  getEarlierReportsWaiting,
  getReportStorage,
  getReportTableData,
  getTableReference,
  getTerms,
} from "./queries"

const ok = (data: unknown): Result => ({ data, error: null })
const fail: Result = { data: null, error: { message: "boom" } }

beforeEach(() => {
  for (const key of Object.keys(results)) delete results[key]
  calls.length = 0
})
afterEach(() => vi.clearAllMocks())

describe("getTerms", () => {
  it("maps every semester, newest first", async () => {
    results.terms = ok([
      {
        id: "t",
        academic_year: "2026-2027",
        semester: "1st_sem",
        is_current: true,
      },
    ])
    expect(await getTerms()).toEqual([
      {
        id: "t",
        academicYear: "2026-2027",
        semester: "1st_sem",
        isCurrent: true,
      },
    ])
  })

  it("throws on a failed read", async () => {
    results.terms = fail
    await expect(getTerms()).rejects.toThrow("getTerms: boom")
  })
})

describe("getReportTableData", () => {
  it("maps reports with the member's name, and the active members' positions", async () => {
    results.accomplishment_reports = ok([
      {
        id: "r1",
        member_id: "m1",
        status: "submitted",
        file_name: "a.pdf",
        file_mime: "application/pdf",
        file_uploaded_at: "2026-12-02T00:00:00Z",
        desk_id: "layout",
        position_ids: ["staff_layout_artist"],
        members: { name: "Ana" },
      },
      {
        id: "r2",
        member_id: "m2",
        status: "accepted",
        file_name: "b.pdf",
        file_mime: "application/pdf",
        file_uploaded_at: "2026-12-03T00:00:00Z",
        desk_id: null,
        position_ids: [],
        members: null,
      },
    ])
    results.member_directory = ok([
      {
        id: "m1",
        name: "Ana",
        positions: [
          {
            position: "staff_layout_artist",
            is_primary: true,
            desk_id: "layout",
          },
          { position: "managing_editor", is_primary: false, desk_id: null },
        ],
      },
      { id: null, name: null, positions: [] },
    ])

    const data = await getReportTableData("t")

    expect(data.reports[0]).toMatchObject({
      id: "r1",
      memberId: "m1",
      memberName: "Ana",
      deskId: "layout",
      positionIds: ["staff_layout_artist"],
    })
    expect(data.reports[1].memberName).toBe("Former member")
    expect(data.members).toEqual([
      {
        id: "m1",
        name: "Ana",
        positions: [
          { position: "staff_layout_artist", deskId: "layout" },
          { position: "managing_editor", deskId: null },
        ],
      },
    ])
    expect(
      calls
        .find((call) => call.table === "accomplishment_reports")
        ?.filters.some(
          (f) => f[0] === "eq" && f[1] === "term_id" && f[2] === "t"
        )
    ).toBe(true)
  })

  it("throws on a failed read, and at the 1,000-row cap", async () => {
    results.accomplishment_reports = fail
    await expect(getReportTableData("t")).rejects.toThrow("boom")

    results.accomplishment_reports = ok([])
    results.member_directory = ok(
      new Array(1000).fill({ id: "x", name: "x", positions: [] })
    )
    await expect(getReportTableData("t")).rejects.toThrow("1000 rows or more")
  })
})

describe("getTableReference", () => {
  it("maps the sections and the position titles", async () => {
    results.desks = ok([{ id: "layout", name: "Layout" }])
    results.positions = ok([{ id: "p", report_title: "Layout Artist" }])
    const reference = await getTableReference()
    expect(reference.desks).toEqual([{ id: "layout", name: "Layout" }])
    expect(reference.positionTitles.get("p")).toBe("Layout Artist")
  })
})

describe("getEarlierReportsWaiting", () => {
  const term = (id: string, year: string, sem: string, current = false) => ({
    id,
    academic_year: year,
    semester: sem,
    is_current: current,
  })
  const SHOWN = {
    id: "t2",
    academicYear: "2026-2027",
    semester: "1st_sem" as const,
    isCurrent: true,
  }

  it("lists earlier semesters with Submitted reports, not the viewer's own", async () => {
    results.accomplishment_reports = ok([
      { terms: term("t1", "2025-2026", "2nd_sem") },
      { terms: term("t2", "2026-2027", "1st_sem", true) },
    ])
    const lines = await getEarlierReportsWaiting(SHOWN, SHOWN, "me")

    expect(lines).toEqual([
      {
        label: "2nd semester 2025-2026",
        count: 1,
        href: "/admin/reports?year=2025-2026&semester=2nd_sem&status=submitted",
      },
    ])
    const filters = calls[0].filters
    expect(filters).toContainEqual(["eq", "status", "submitted"])
    expect(filters).toContainEqual(["neq", "member_id", "me"])
  })

  it("throws on a failed read", async () => {
    results.accomplishment_reports = fail
    await expect(getEarlierReportsWaiting(SHOWN, SHOWN, "me")).rejects.toThrow(
      "boom"
    )
  })
})

describe("countReportsToReviewForViewer", () => {
  it("is the database's count", async () => {
    rpc.mockResolvedValue({ data: 2, error: null })
    expect(await countReportsToReviewForViewer()).toBe(2)
    expect(rpc).toHaveBeenCalledWith("count_reports_to_review")
  })

  it("throws on a failed read", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } })
    await expect(countReportsToReviewForViewer()).rejects.toThrow("boom")
  })
})

describe("getReportStorage", () => {
  it("maps the one row", async () => {
    rpc.mockResolvedValue({
      data: [
        {
          used_bytes: 100,
          limit_bytes: 400,
          stored_reports: 3,
          average_bytes: 30,
        },
      ],
      error: null,
    })
    expect(await getReportStorage()).toEqual({
      usedBytes: 100,
      limitBytes: 400,
      storedReports: 3,
      averageBytes: 30,
    })
  })

  it("is null when the database returns no row", async () => {
    rpc.mockResolvedValue({ data: [], error: null })
    expect(await getReportStorage()).toBeNull()
  })

  it("throws on a failed read", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } })
    await expect(getReportStorage()).rejects.toThrow("boom")
  })
})
