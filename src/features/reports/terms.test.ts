import { describe, expect, it } from "vitest"

import {
  formatWindowTime,
  nextTerm,
  SEMESTERS,
  semesterLabel,
  termLabel,
  windowStatus,
} from "./terms"

describe("terms", () => {
  it("lists the semesters from the generated enum", () => {
    expect(SEMESTERS).toEqual(["1st_sem", "2nd_sem"])
  })

  it("labels a semester and a term", () => {
    expect(semesterLabel("2nd_sem")).toBe("2nd semester")
    expect(termLabel({ academicYear: "2026-2027", semester: "1st_sem" })).toBe(
      "1st semester 2026-2027"
    )
  })

  it("suggests the semester after the current one", () => {
    expect(nextTerm(null)).toBeNull()
    expect(
      nextTerm({ academicYear: "2026-2027", semester: "1st_sem" })
    ).toEqual({ academicYear: "2026-2027", semester: "2nd_sem" })
    expect(
      nextTerm({ academicYear: "2026-2027", semester: "2nd_sem" })
    ).toEqual({ academicYear: "2027-2028", semester: "1st_sem" })
  })

  describe("windowStatus", () => {
    // Opens Dec 7, 2026 8:00 AM PHT; closes Dec 19, 2026 5:00 PM PHT.
    const OPENS = "2026-12-07T00:00:00Z"
    const CLOSES = "2026-12-19T09:00:00Z"

    it.each([
      ["2026-12-05T02:00:00Z", "Opens in 2 days"],
      ["2026-12-06T02:00:00Z", "Opens in 1 day"],
      ["2026-12-06T23:59:00Z", "Opens today"],
      ["2026-12-07T00:00:00Z", "Open now · closes in 12 days"],
      ["2026-12-16T02:00:00Z", "Open now · closes in 3 days"],
      ["2026-12-18T15:00:00Z", "Open now · closes in 1 day"],
      ["2026-12-19T08:59:00Z", "Open now · closes today"],
      ["2026-12-19T09:00:00Z", "Closed"],
      ["2027-01-10T00:00:00Z", "Closed"],
    ])("at %s reads %j", (now, expected) => {
      expect(windowStatus(OPENS, CLOSES, new Date(now))).toBe(expected)
    })

    it("says nothing while the window isn't set", () => {
      expect(windowStatus(null, null, new Date())).toBeNull()
    })
  })

  it("formats an instant in Philippine time", () => {
    expect(formatWindowTime("2026-12-01T00:00:00Z")).toBe(
      "Dec 1, 2026 8:00 AM PHT"
    )
  })
})
