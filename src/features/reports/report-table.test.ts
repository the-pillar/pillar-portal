import { describe, expect, it } from "vitest"

import {
  buildRows,
  countByStatus,
  earlierWaiting,
  emptyView,
  paginate,
  parseFilters,
  pickTerm,
  reportsHref,
  rowFocusTarget,
  viewRows,
  waitingLine,
  type DirectoryMember,
  type ReportRecord,
  type TableReference,
  type TermOption,
  withReviewCapabilities,
} from "./report-table"

const T1: TermOption = {
  id: "t1",
  academicYear: "2025-2026",
  semester: "2nd_sem",
  isCurrent: false,
}
const T2: TermOption = {
  id: "t2",
  academicYear: "2026-2027",
  semester: "1st_sem",
  isCurrent: true,
}
const T3: TermOption = {
  id: "t3",
  academicYear: "2026-2027",
  semester: "2nd_sem",
  isCurrent: false,
}
const TERMS = [T3, T2, T1]
const DESKS = ["layout", "photo"]

const REFERENCE: TableReference = {
  desks: [
    { id: "layout", name: "Layout" },
    { id: "photo", name: "Photo" },
  ],
  positionTitles: new Map([
    ["staff_layout_artist", "Layout Artist"],
    ["head_layout_artist", "Head Layout Artist"],
    ["staff_photojournalist", "Photojournalist"],
    ["managing_editor", "Managing Editor"],
  ]),
}

function report(over: Partial<ReportRecord> & { id: string }): ReportRecord {
  return {
    memberId: `m-${over.id}`,
    memberName: `Name ${over.id}`,
    status: "submitted",
    fileName: "a.pdf",
    fileMime: "application/pdf",
    fileSize: 1000,
    fileVersion: 1,
    fileUploadedAt: "2026-12-02T01:00:00Z",
    deskId: "layout",
    positionIds: ["staff_layout_artist"],
    ...over,
  }
}

function member(
  id: string,
  name: string,
  positions: DirectoryMember["positions"]
): DirectoryMember {
  return { id, name, positions }
}

describe("parseFilters", () => {
  it("defaults to the current term, all sections, all statuses, page 1", () => {
    expect(parseFilters({}, TERMS, DESKS)).toEqual({
      term: T2,
      section: "all",
      status: "all",
      page: 1,
    })
  })

  it("reads each filter from the URL", () => {
    expect(
      parseFilters(
        {
          year: "2025-2026",
          semester: "2nd_sem",
          section: "layout",
          status: "needs_revision",
          page: "3",
        },
        TERMS,
        DESKS
      )
    ).toEqual({
      term: T1,
      section: "layout",
      status: "needs_revision",
      page: 3,
    })
  })

  it("keeps Editorial Board as a section", () => {
    expect(
      parseFilters({ section: "editorial_board" }, TERMS, DESKS)?.section
    ).toBe("editorial_board")
  })

  it("falls back to the default for an unknown value", () => {
    expect(
      parseFilters(
        {
          status: "x",
          page: "99x",
          year: "1999",
          semester: "1st_sem",
          section: "nope",
        },
        TERMS,
        DESKS
      )
    ).toEqual({ term: T2, section: "all", status: "all", page: 1 })
    expect(parseFilters({ page: "0" }, TERMS, DESKS)?.page).toBe(1)
    expect(parseFilters({ page: "-2" }, TERMS, DESKS)?.page).toBe(1)
  })

  it("falls back to the current term for a year and semester that never ran", () => {
    expect(
      parseFilters({ year: "2025-2026", semester: "1st_sem" }, TERMS, DESKS)
        ?.term
    ).toBe(T2)
  })

  it("takes the first of a repeated parameter", () => {
    expect(
      parseFilters({ status: ["accepted", "x"] }, TERMS, DESKS)?.status
    ).toBe("accepted")
  })

  it("is null with no term at all", () => {
    expect(parseFilters({}, [], DESKS)).toBeNull()
  })
})

describe("reportsHref", () => {
  it("leaves every default out", () => {
    expect(
      reportsHref({ term: T2, section: "all", status: "all", page: 1 }, T2)
    ).toBe("/admin/reports")
  })

  it("carries the term only when it isn't the current one", () => {
    expect(
      reportsHref(
        { term: T1, section: "layout", status: "submitted", page: 2 },
        T2
      )
    ).toBe(
      "/admin/reports?year=2025-2026&semester=2nd_sem&section=layout&status=submitted&page=2"
    )
  })
})

describe("pickTerm", () => {
  it("keeps the semester when the year has it, else that year's newest", () => {
    expect(pickTerm(TERMS, "2026-2027", "2nd_sem")).toBe(T3)
    expect(pickTerm(TERMS, "2025-2026", "1st_sem")).toBe(T1)
    expect(pickTerm(TERMS, "1999", "1st_sem")).toBeNull()
  })
})

describe("buildRows", () => {
  it("lists every report, deactivated members included, and a Not submitted row per active member with none", () => {
    const rows = buildRows(
      [
        report({ id: "r1", memberId: "gone", memberName: "Zed Former" }),
        report({ id: "r2", memberId: "a", memberName: "Ana" }),
      ],
      [
        member("a", "Ana", []),
        member("b", "Ben", [
          { position: "staff_photojournalist", deskId: "photo" },
        ]),
      ],
      REFERENCE
    )
    expect(rows.map((row) => [row.name, row.status])).toEqual([
      ["Ana", "submitted"],
      ["Ben", "not_submitted"],
      ["Zed Former", "submitted"],
    ])
  })

  it("files a report under its snapshot section and positions, not the member's current ones", () => {
    const rows = buildRows(
      [report({ id: "r1", memberId: "a", memberName: "Ana" })],
      [
        member("a", "Ana", [
          { position: "staff_photojournalist", deskId: "photo" },
        ]),
      ],
      REFERENCE
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      section: "Layout",
      deskId: "layout",
      positions: "Layout Artist",
      reportId: "r1",
    })
  })

  it("gives a Not submitted row the current primary section and every position title", () => {
    const [row] = buildRows(
      [],
      [
        member("b", "Ben", [
          { position: "head_layout_artist", deskId: "layout" },
          { position: "managing_editor", deskId: null },
        ]),
      ],
      REFERENCE
    )
    expect(row).toMatchObject({
      status: "not_submitted",
      section: "Layout",
      positions: "Head Layout Artist, Managing Editor",
      reportId: null,
      fileName: null,
    })
  })

  it("names no desk Editorial Board", () => {
    const [row] = buildRows(
      [report({ id: "r1", deskId: null, positionIds: ["managing_editor"] })],
      [],
      REFERENCE
    )
    expect(row).toMatchObject({ section: "Editorial Board", deskId: null })
  })

  it("sorts by name, then key", () => {
    const rows = buildRows(
      [
        report({ id: "r2", memberName: "Ana" }),
        report({ id: "r1", memberName: "Ana" }),
        report({ id: "r0", memberName: "Abe" }),
      ],
      [],
      REFERENCE
    )
    expect(rows.map((row) => row.key)).toEqual(["r0", "r1", "r2"])
  })
})

describe("viewRows files", () => {
  it("lists every filtered row with a file across pages, none without", () => {
    const reports = Array.from({ length: 60 }, (_, i) =>
      report({ id: `r${String(i).padStart(2, "0")}`, fileSize: 100 + i })
    )
    const rows = buildRows(
      reports,
      [{ id: "m-x", name: "Zed", positions: [] }],
      REFERENCE
    )
    const all = viewRows(rows, { section: "all", status: "all", page: 1 })
    expect(all.page.rows).toHaveLength(50)
    expect(all.files).toHaveLength(60)
    const notSubmitted = viewRows(rows, {
      section: "all",
      status: "not_submitted",
      page: 1,
    })
    expect(notSubmitted.files).toEqual([])
  })
})

describe("viewRows", () => {
  const reports = [
    report({ id: "r1", memberName: "Ana", status: "submitted" }),
    report({ id: "r2", memberName: "Cy", status: "accepted", deskId: "photo" }),
    report({
      id: "r3",
      memberName: "Di",
      status: "needs_revision",
      deskId: null,
    }),
  ]
  const members = [
    member("m-r1", "Ana", []),
    member("n1", "Ben", [
      { position: "staff_layout_artist", deskId: "layout" },
    ]),
    member("n2", "Eve", [{ position: "managing_editor", deskId: null }]),
  ]
  const rows = buildRows(reports, members, REFERENCE)

  it("counts the chips for the whole term by default", () => {
    const view = viewRows(rows, { section: "all", status: "all", page: 1 })
    expect(view.counts).toEqual({
      all: 5,
      not_submitted: 2,
      submitted: 1,
      needs_revision: 1,
      accepted: 1,
    })
    expect(view.page.rows.map((row) => row.name)).toEqual([
      "Ana",
      "Ben",
      "Cy",
      "Di",
      "Eve",
    ])
  })

  it("counts every chip for the chosen section only", () => {
    const view = viewRows(rows, { section: "layout", status: "all", page: 1 })
    expect(view.counts).toEqual({
      all: 2,
      not_submitted: 1,
      submitted: 1,
      needs_revision: 0,
      accepted: 0,
    })
  })

  it("Editorial Board is the rows whose section is null", () => {
    const view = viewRows(rows, {
      section: "editorial_board",
      status: "all",
      page: 1,
    })
    expect(view.page.rows.map((row) => row.name)).toEqual(["Di", "Eve"])
  })

  it("filters the rows by status, leaving the counts alone", () => {
    const view = viewRows(rows, {
      section: "all",
      status: "not_submitted",
      page: 1,
    })
    expect(view.page.rows.map((row) => row.name)).toEqual(["Ben", "Eve"])
    expect(view.counts.all).toBe(5)
  })

  it("says whether the term has any report", () => {
    expect(
      viewRows(rows, { section: "all", status: "all", page: 1 }).noReports
    ).toBe(false)
    const none = buildRows([], members, REFERENCE)
    expect(
      viewRows(none, { section: "all", status: "all", page: 1 }).noReports
    ).toBe(true)
  })
})

describe("paginate", () => {
  const many = Array.from(
    { length: 84 },
    (_, i) =>
      buildRows(
        [report({ id: `r${String(i).padStart(2, "0")}` })],
        [],
        REFERENCE
      )[0]
  )

  it("shows 50 rows of 84 on page 1 of 2", () => {
    const page = paginate(many, 1)
    expect(page).toMatchObject({ page: 1, pageCount: 2, total: 84 })
    expect(page.rows).toHaveLength(50)
  })

  it("clamps a page past the end to the last", () => {
    const page = paginate(many, 99)
    expect(page.page).toBe(2)
    expect(page.rows).toHaveLength(34)
  })

  it("is one empty page with no rows", () => {
    expect(paginate([], 5)).toMatchObject({ page: 1, pageCount: 1, rows: [] })
  })
})

describe("countByStatus", () => {
  it("counts an empty list as zeroes", () => {
    expect(countByStatus([]).all).toBe(0)
  })
})

describe("emptyView", () => {
  const filters = { term: T2, section: "all", status: "all" as const }
  const label = "1st semester 2026-2027"

  it("points at Not submitted when nothing is submitted, even with rows to list", () => {
    const rows = buildRows([], [member("n", "Ben", [])], REFERENCE)
    const view = viewRows(rows, { ...filters, page: 1 })
    expect(emptyView(view, filters, label, T2)).toEqual({
      title: "No reports submitted for 1st semester 2026-2027 yet.",
      actionLabel: "Show not submitted",
      href: "/admin/reports?status=not_submitted",
    })
  })

  it("lists the Not submitted rows once that filter is on", () => {
    const rows = buildRows([], [member("n", "Ben", [])], REFERENCE)
    const on = { ...filters, status: "not_submitted" as const }
    expect(
      emptyView(viewRows(rows, { ...on, page: 1 }), on, label, T2)
    ).toBeNull()
  })

  it("says no match, with Show all, when the filters match nothing", () => {
    const rows = buildRows([report({ id: "r1" })], [], REFERENCE)
    const on = { term: T1, section: "photo", status: "accepted" as const }
    const view = viewRows(rows, { ...on, page: 1 })
    expect(emptyView(view, on, label, T2)).toEqual({
      title: "No reports match these filters.",
      actionLabel: "Show all",
      href: "/admin/reports?year=2025-2026&semester=2nd_sem",
    })
  })

  it("is null while there are rows", () => {
    const rows = buildRows([report({ id: "r1" })], [], REFERENCE)
    expect(
      emptyView(viewRows(rows, { ...filters, page: 1 }), filters, label, T2)
    ).toBeNull()
  })
})

describe("earlierWaiting", () => {
  it("makes one line per earlier semester, linked to it filtered to Submitted", () => {
    const lines = earlierWaiting([T1, T1, T2, T3], T2, T2)
    expect(lines).toEqual([
      {
        label: "2nd semester 2025-2026",
        count: 2,
        href: "/admin/reports?year=2025-2026&semester=2nd_sem&status=submitted",
      },
    ])
  })

  it("is gone while that term is shown, and ignores later terms", () => {
    expect(earlierWaiting([T1], T1, T2)).toEqual([])
    expect(earlierWaiting([T3], T2, T2)).toEqual([])
  })

  it("counts the same year's 1st semester as earlier than its 2nd", () => {
    expect(earlierWaiting([T2], T3, T2)).toHaveLength(1)
  })

  it("lists the oldest semester first", () => {
    const old: TermOption = {
      ...T1,
      id: "t0",
      academicYear: "2024-2025",
    }
    expect(earlierWaiting([T1, old], T2, T2).map((l) => l.label)).toEqual([
      "2nd semester 2024-2025",
      "2nd semester 2025-2026",
    ])
  })
})

describe("waitingLine", () => {
  it("is singular and plural", () => {
    expect(waitingLine({ label: "X", count: 1 })).toBe(
      "1 report from X is waiting for review."
    )
    expect(waitingLine({ label: "X", count: 3 })).toBe(
      "3 reports from X are waiting for review."
    )
  })
})

describe("rowFocusTarget", () => {
  it("moves with the arrows, Home and End, and stops at the ends", () => {
    expect(rowFocusTarget("ArrowDown", 0, 2)).toBe(1)
    expect(rowFocusTarget("ArrowDown", 2, 2)).toBe(2)
    expect(rowFocusTarget("ArrowUp", 1, 2)).toBe(0)
    expect(rowFocusTarget("ArrowUp", 0, 2)).toBe(0)
    expect(rowFocusTarget("Home", 2, 2)).toBe(0)
    expect(rowFocusTarget("End", 0, 2)).toBe(2)
    expect(rowFocusTarget("a", 0, 2)).toBeNull()
  })
})

describe("withReviewCapabilities", () => {
  it("sets Accept and Send back from the map, and nothing for a row it doesn't name", () => {
    const rows = buildRows(
      [report({ id: "a" }), report({ id: "b" })],
      [],
      REFERENCE
    )
    const result = withReviewCapabilities(
      rows,
      new Map([["a", { canAccept: false, canSendBack: true }]])
    )

    expect(result.map((r) => [r.reportId, r.canAccept, r.canSendBack])).toEqual(
      [
        ["a", false, true],
        ["b", false, false],
      ]
    )
    expect(result[0].fileVersion).toBe(1)
  })

  it("never offers a Not submitted row anything", () => {
    const rows = buildRows([], [member("m1", "Ana", [])], REFERENCE)
    expect(
      withReviewCapabilities(
        rows,
        new Map([["m1", { canAccept: true, canSendBack: true }]])
      )[0]
    ).toMatchObject({ canAccept: false, canSendBack: false, fileVersion: null })
  })
})
