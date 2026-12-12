import { describe, expect, it } from "vitest"

import {
  CHECKLIST_ITEMS,
  MEMBER_CHECKLIST,
  missingLine,
  nextNote,
  type ChecklistId,
} from "./review-checklist"

const ids = CHECKLIST_ITEMS.map((item) => item.id)
const ticked = (...which: ChecklistId[]) => new Set<ChecklistId>(which)

describe("the checklist's wordings", () => {
  it("has the five items in the member's and the reviewer's words", () => {
    expect(MEMBER_CHECKLIST).toEqual([
      "Name",
      "Position",
      'Signature (your own, under "Prepared by")',
      "At least 3 tasks each month",
      "Proof for each output (a link or a screenshot)",
    ])
    expect(CHECKLIST_ITEMS.map((item) => item.reviewer)).toEqual([
      "Name",
      "Position",
      'Signature (the member\'s own, under "Prepared by")',
      "At least 3 tasks each month",
      "Proof for each output (a link or a screenshot)",
    ])
  })
})

describe("missingLine", () => {
  it("lists every unticked item, and nothing once all are ticked", () => {
    expect(missingLine(ticked())).toBe(
      "Missing: name, position, signature, at least 3 tasks each month, proof for each output"
    )
    expect(missingLine(ticked("name", "position", "tasks", "proof"))).toBe(
      "Missing: signature"
    )
    expect(missingLine(ticked(...ids))).toBe("")
  })
})

describe("nextNote", () => {
  it("swaps the Missing line and keeps text added after it", () => {
    expect(
      nextNote(
        "Missing: signature, proof on page 2",
        "Missing: signature, proof",
        "Missing: signature"
      )
    ).toBe("Missing: signature on page 2")
    expect(
      nextNote(
        "Missing: signature\nSee page 2.",
        "Missing: signature",
        "Missing: signature, position"
      )
    ).toBe("Missing: signature, position\nSee page 2.")
  })

  it("drops the line once everything is ticked, keeping the reviewer's text", () => {
    expect(nextNote("Missing: signature", "Missing: signature", "")).toBe("")
    expect(
      nextNote("Missing: signature\nSee page 2.", "Missing: signature", "")
    ).toBe("See page 2.")
    expect(
      nextNote("Missing: signature on page 2", "Missing: signature", "")
    ).toBe("on page 2")
  })

  it("uses the new line for an empty note", () => {
    expect(nextNote("", "Missing: signature", "Missing: name")).toBe(
      "Missing: name"
    )
  })

  it("leaves the reviewer's own text alone", () => {
    expect(
      nextNote("Please redo it.", "Missing: signature", "Missing: name")
    ).toBe("Please redo it.")
    expect(nextNote("Please redo it.", "", "Missing: name")).toBe(
      "Please redo it."
    )
  })
})
