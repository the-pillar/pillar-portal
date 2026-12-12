import type { ReactElement } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

const {
  getTerms,
  getTableReference,
  getReportTableData,
  getEarlierReportsWaiting,
  getReviewCapabilities,
} = vi.hoisted(() => ({
  getTerms: vi.fn(),
  getTableReference: vi.fn(),
  getReportTableData: vi.fn(),
  getEarlierReportsWaiting: vi.fn(),
  getReviewCapabilities: vi.fn(),
}))

vi.mock("../queries", () => ({
  getTerms,
  getTableReference,
  getReportTableData,
  getEarlierReportsWaiting,
  getReviewCapabilities,
}))
vi.mock("@/lib/env.server", () => ({ exportMaxBytes: 150 * 1024 * 1024 }))
vi.mock("./report-filters", () => ({ ReportFilterBar: () => null }))
vi.mock("./report-table", () => ({ ReportTable: () => null }))

import { ReportFilterBar } from "./report-filters"
import { ReportTable } from "./report-table"
import { ReportsTableSection } from "./reports-table-section"

afterEach(() => vi.clearAllMocks())

type El = ReactElement<{ children?: unknown } & Record<string, unknown>>

function walk(node: unknown, out: El[] = []): El[] {
  if (Array.isArray(node)) node.forEach((child) => walk(child, out))
  else if (node && typeof node === "object" && "props" in node) {
    out.push(node as El)
    walk((node as El).props.children, out)
  }
  return out
}

const T2 = {
  id: "t2",
  academicYear: "2026-2027",
  semester: "1st_sem",
  isCurrent: true,
}
const T1 = {
  id: "t1",
  academicYear: "2025-2026",
  semester: "2nd_sem",
  isCurrent: false,
}

function setup() {
  getTerms.mockResolvedValue([T2, T1])
  getTableReference.mockResolvedValue({
    desks: [{ id: "layout", name: "Layout" }],
    positionTitles: new Map([["staff_layout_artist", "Layout Artist"]]),
  })
  getReportTableData.mockResolvedValue({
    reports: [
      {
        id: "r1",
        memberId: "m1",
        memberName: "Ana",
        status: "submitted",
        fileName: "a.pdf",
        fileMime: "application/pdf",
        fileVersion: 3,
        fileUploadedAt: "2026-12-02T00:00:00Z",
        deskId: "layout",
        positionIds: ["staff_layout_artist"],
      },
    ],
    members: [
      { id: "m1", name: "Ana", positions: [] },
      { id: "m2", name: "Ben", positions: [] },
    ],
  })
  getEarlierReportsWaiting.mockResolvedValue([])
  getReviewCapabilities.mockResolvedValue(new Map())
}

const render = async (params: Record<string, string> = {}) =>
  walk(await ReportsTableSection({ params, viewerId: "me" }))

describe("ReportsTableSection", () => {
  it("reads the current term by default and shows the chips' counts and the rows", async () => {
    setup()
    const tree = await render()

    expect(getReportTableData).toHaveBeenCalledWith("t2")
    const bar = tree.find((el) => el.type === ReportFilterBar)
    expect(bar?.props.chips).toEqual([
      { value: "all", label: "All", count: 2 },
      { value: "not_submitted", label: "Not submitted", count: 1 },
      { value: "submitted", label: "Submitted", count: 1 },
      { value: "needs_revision", label: "Needs revision", count: 0 },
      { value: "accepted", label: "Accepted", count: 0 },
    ])
    expect(bar?.props.sections).toEqual([
      { value: "layout", label: "Layout" },
      { value: "editorial_board", label: "Editorial Board" },
    ])
    const table = tree.find((el) => el.type === ReportTable)
    expect(
      (table?.props.rows as { name: string }[]).map((r) => r.name)
    ).toEqual(["Ana", "Ben"])
    expect(table?.props).toMatchObject({ page: 1, pageCount: 1, empty: null })
  })

  it("asks for the capabilities of the shown page's reports only and puts them on the rows", async () => {
    setup()
    getReviewCapabilities.mockResolvedValue(
      new Map([["r1", { canAccept: true, canSendBack: true }]])
    )
    const table = (await render()).find((el) => el.type === ReportTable)

    expect(getReviewCapabilities).toHaveBeenCalledWith(["r1"])
    const rows = table?.props.rows as {
      name: string
      fileVersion: number | null
      canAccept: boolean
      canSendBack: boolean
    }[]
    expect(rows.find((r) => r.name === "Ana")).toMatchObject({
      fileVersion: 3,
      canAccept: true,
      canSendBack: true,
    })
    expect(rows.find((r) => r.name === "Ben")).toMatchObject({
      fileVersion: null,
      canAccept: false,
      canSendBack: false,
    })
    expect(table?.props.termText).toBe("1st semester 2026-2027")
  })

  it("applies the URL's term and status, falling back on junk", async () => {
    setup()
    const tree = await render({
      year: "2025-2026",
      semester: "2nd_sem",
      status: "submitted",
    })
    expect(getReportTableData).toHaveBeenCalledWith("t1")
    expect(getEarlierReportsWaiting).toHaveBeenCalledWith(T1, T2, "me")
    expect(
      tree.find((el) => el.type === ReportTable)?.props.rows as unknown[]
    ).toHaveLength(1)

    vi.clearAllMocks()
    setup()
    await render({ status: "x", year: "1999", page: "99" })
    expect(getReportTableData).toHaveBeenCalledWith("t2")
  })

  it("shows one pointer line per earlier semester still waiting", async () => {
    setup()
    getEarlierReportsWaiting.mockResolvedValue([
      {
        label: "2nd semester 2025-2026",
        count: 1,
        href: "/admin/reports?year=2025-2026&semester=2nd_sem&status=submitted",
      },
    ])
    const tree = await render()

    const link = tree.find(
      (el) =>
        el.props.href ===
        "/admin/reports?year=2025-2026&semester=2nd_sem&status=submitted"
    )
    expect(link?.props.children).toBe(
      "1 report from 2nd semester 2025-2026 is waiting for review."
    )
  })

  it("points an empty term at the Not submitted filter", async () => {
    setup()
    getReportTableData.mockResolvedValue({
      reports: [],
      members: [{ id: "m2", name: "Ben", positions: [] }],
    })
    const table = (await render()).find((el) => el.type === ReportTable)

    expect(table?.props.empty).toMatchObject({
      title: "No reports submitted for 1st semester 2026-2027 yet.",
      actionLabel: "Show not submitted",
    })
  })

  it("links Next to the following page", async () => {
    setup()
    getReportTableData.mockResolvedValue({
      reports: [],
      members: Array.from({ length: 60 }, (_, i) => ({
        id: `m${i}`,
        name: `N${String(i).padStart(2, "0")}`,
        positions: [],
      })),
    })
    const table = (await render({ status: "not_submitted" })).find(
      (el) => el.type === ReportTable
    )

    expect(table?.props).toMatchObject({
      page: 1,
      pageCount: 2,
      prevHref: null,
      nextHref: "/admin/reports?status=not_submitted&page=2",
    })
  })

  it("renders nothing before any semester", async () => {
    setup()
    getTerms.mockResolvedValue([])
    expect(await ReportsTableSection({ params: {}, viewerId: "me" })).toBeNull()
  })
})
