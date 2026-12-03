import { describe, expect, it } from "vitest"

import {
  formatWindowTime,
  nextTerm,
  SEMESTERS,
  semesterLabel,
  termLabel,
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

  it("formats an instant in Philippine time", () => {
    expect(formatWindowTime("2026-12-01T00:00:00Z")).toBe(
      "Dec 1, 2026 8:00 AM PHT"
    )
  })
})
