import { describe, expect, it } from "vitest"

import {
  entryNames,
  exportCapCode,
  exportCapMessage,
  fold,
  nameStem,
  preparingCopy,
  splitName,
  tooLargeCopy,
  zipName,
} from "./export-names"

const MB = 1024 * 1024
const PDF = "application/pdf"
const DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

describe("names", () => {
  it.each([
    ["Juan dela Cruz", "dela_Cruz_Juan"],
    ["María de la Peña", "de_la_Pena_Maria"],
    ["Juan Cruz Jr.", "Cruz_Juan_Jr"],
    ["Mariel", "Mariel"],
    ["Ana de los Santos III", "de_los_Santos_Ana_III"],
    ["Pedro DEL Rosario", "DEL_Rosario_Pedro"],
    ["Lia Santa Maria", "Santa_Maria_Lia"],
    ["Joy Sta. Ana", "Sta_Ana_Joy"],
    ["Mary Ann San Jose", "San_Jose_Mary_Ann"],
    ["张伟", "Member"],
    ["  ", "Member"],
  ])("%s becomes %s", (name, stem) => {
    expect(nameStem(name)).toBe(stem)
  })

  it("splits the surname, the given name and the suffix", () => {
    expect(splitName("Juan Cruz Jr.")).toEqual({
      surname: "Cruz",
      given: "Juan",
      suffix: "Jr.",
    })
    // A lone suffix-like word is the name, not a suffix.
    expect(splitName("Iv")).toEqual({ surname: "Iv", given: "", suffix: "" })
  })

  it("folds to ASCII letters, digits and underscores", () => {
    expect(fold("Ñandú / O'Brien-2")).toBe("Nandu_O_Brien_2")
  })
})

describe("entryNames", () => {
  const id = (n: number) =>
    `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`
  const file = (
    n: number,
    over: Partial<Parameters<typeof entryNames>[0][number]> = {}
  ) => ({
    reportId: id(n),
    memberName: "Juan dela Cruz",
    deskName: "Layout",
    mime: PDF,
    ...over,
  })

  it("is <section>/<Surname>_<Given>_<8-char id>.<ext>", () => {
    expect(
      entryNames([file(1), file(2, { mime: DOCX, deskName: "Sports Desk" })])
    ).toEqual([
      "Layout/dela_Cruz_Juan_00000001.pdf",
      "Sports_Desk/dela_Cruz_Juan_00000002.docx",
    ])
  })

  it("files a report with no section under Editorial_Board", () => {
    expect(entryNames([file(1, { deskName: null })])[0]).toMatch(
      /^Editorial_Board\//
    )
  })

  it("keeps every name within 100 characters, giving up the name's end", () => {
    const [name] = entryNames([
      file(1, { memberName: "A".repeat(300) + " " + "B".repeat(300) }),
    ])
    expect(name).toHaveLength(100)
    expect(name).toMatch(/_00000001\.pdf$/)
  })

  it("never repeats a name, even in another case", () => {
    const names = entryNames([
      file(1, { reportId: "abcdef12-0000-4000-8000-000000000000" }),
      file(2, { reportId: "ABCDEF12-0000-4000-8000-000000000001" }),
      file(3, { reportId: "abcdef12-0000-4000-8000-000000000002" }),
    ])
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(3)
    expect(names.every((n) => n.length <= 100)).toBe(true)
  })

  it("only ever uses ASCII letters, digits and _ in a name", () => {
    const [name] = entryNames([
      file(1, { memberName: "Zoë  O'Neil/..\\x", deskName: "Photo & Video" }),
    ])
    expect(name).toMatch(/^[A-Za-z0-9_]+\/[A-Za-z0-9_]+\.pdf$/)
  })
})

describe("zipName and copy", () => {
  it("names the semester and year", () => {
    expect(zipName({ academicYear: "2026-2027", semester: "1st_sem" })).toBe(
      "ThePillar_Reports_1stSem_2026-2027.zip"
    )
    expect(zipName({ academicYear: "2026-2027", semester: "2nd_sem" })).toBe(
      "ThePillar_Reports_2ndSem_2026-2027.zip"
    )
  })

  it("checks both caps and says so verbatim", () => {
    const max = 150 * MB
    expect(exportCapCode({ count: 100, bytes: max }, max)).toBeNull()
    expect(exportCapCode({ count: 101, bytes: 1 }, max)).toBe(
      "reports.export_too_many"
    )
    expect(exportCapCode({ count: 1, bytes: max + 1 }, max)).toBe(
      "reports.export_too_large"
    )
    expect(exportCapMessage({ count: 130, bytes: 1 }, max)).toBe(
      "Select up to 100 files per export"
    )
    expect(exportCapMessage({ count: 3, bytes: 151.2 * MB }, max)).toBe(
      "That's 151.2 MB — export at most 150 MB at a time."
    )
    expect(exportCapMessage({ count: 0, bytes: 0 }, max)).toBeNull()
    // Rounded up, so a size over the cap never reads as at it.
    expect(tooLargeCopy(max + 1, max)).toBe(
      "That's 150.1 MB — export at most 150 MB at a time."
    )
    expect(preparingCopy(42)).toBe("Preparing 42 files…")
  })
})
