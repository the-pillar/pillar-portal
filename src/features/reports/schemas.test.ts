import { describe, expect, it } from "vitest"

import { reportWindowSchema, termCreateSchema } from "./schemas"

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
