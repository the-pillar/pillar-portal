import { describe, expect, it } from "vitest"

import {
  acceptReportSchema,
  exportRequestSchema,
  reportWindowSchema,
  sendBackReportSchema,
  termCreateSchema,
} from "./schemas"

describe("termCreateSchema", () => {
  it("accepts a school year and a semester", () => {
    expect(
      termCreateSchema.safeParse({
        academicYear: " 2026-2027 ",
        semester: "1st_sem",
      })
    ).toMatchObject({ success: true, data: { academicYear: "2026-2027" } })
  })

  it.each(["2026-2028", "26-27", "2026", "2027-2026", ""])(
    "refuses the year %j",
    (academicYear) => {
      expect(
        termCreateSchema.safeParse({ academicYear, semester: "1st_sem" })
          .success
      ).toBe(false)
    }
  )

  it("refuses an unknown semester", () => {
    expect(
      termCreateSchema.safeParse({
        academicYear: "2026-2027",
        semester: "summer",
      }).success
    ).toBe(false)
  })
})

describe("reportWindowSchema", () => {
  it("accepts a window that closes after it opens", () => {
    expect(
      reportWindowSchema.safeParse({
        opensAt: "2026-12-01T08:00",
        closesAt: "2026-12-15T17:00",
      }).success
    ).toBe(true)
  })

  it.each(["2026-12-15T17:00", "2026-11-01T08:00"])(
    "refuses a close at %s that isn't after the open",
    (closesAt) => {
      const result = reportWindowSchema.safeParse({
        opensAt: "2026-12-15T17:00",
        closesAt,
      })
      expect(result.success).toBe(false)
    }
  )

  it("refuses a value that isn't a datetime-local one", () => {
    expect(
      reportWindowSchema.safeParse({ opensAt: "soon", closesAt: "later" })
        .success
    ).toBe(false)
  })
})

describe("the review schemas", () => {
  const REPORT = "00000000-0000-4000-8000-000000000001"

  it("take a report id and a file version", () => {
    expect(
      acceptReportSchema.safeParse({ reportId: REPORT, fileVersion: 1 }).success
    ).toBe(true)
    expect(
      acceptReportSchema.safeParse({ reportId: "x", fileVersion: 1 }).success
    ).toBe(false)
    expect(
      acceptReportSchema.safeParse({ reportId: REPORT, fileVersion: 0 }).success
    ).toBe(false)
  })

  it("trim the note and refuse a blank or 5,001-character one", () => {
    const parse = (note: string) =>
      sendBackReportSchema.safeParse({ reportId: REPORT, fileVersion: 1, note })
    expect(parse("  Missing: name ")).toMatchObject({
      success: true,
      data: { note: "Missing: name" },
    })
    expect(parse("  ").success).toBe(false)
    expect(parse("x".repeat(5000)).success).toBe(true)
    expect(parse("x".repeat(5001)).success).toBe(false)
  })
})

describe("exportRequestSchema", () => {
  const A = "00000000-0000-4000-8000-000000000001"
  const B = "00000000-0000-4000-8000-000000000002"

  it("accepts ids, each once, even past 100 (the route refuses those with its own code)", () => {
    expect(exportRequestSchema.safeParse({ ids: [A, B] }).success).toBe(true)
    const many = Array.from(
      { length: 130 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`
    )
    expect(exportRequestSchema.safeParse({ ids: many }).success).toBe(true)
  })

  it.each([
    ["empty", { ids: [] }],
    ["missing", {}],
    ["repeated", { ids: [A, A] }],
    ["not uuids", { ids: ["x"] }],
    ["extra keys", { ids: [A], more: 1 }],
    ["not an array", { ids: A }],
  ])("refuses ids that are %s", (_label, body) => {
    expect(exportRequestSchema.safeParse(body).success).toBe(false)
  })
})
