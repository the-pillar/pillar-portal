import { describe, expect, it } from "vitest"

import { dayAndTime, dueLine, isWindowOpen, windowLine } from "./report-window"

// Closes Dec 15, 2026 5:30 PM Manila.
const CLOSES = "2026-12-15T09:30:00Z"
const OPENS = "2026-12-01T00:00:00Z"

describe("dueLine", () => {
  it("is plain more than three Manila days out", () => {
    expect(dueLine(CLOSES, new Date("2026-12-11T04:00:00Z"))).toBe(
      "Due Dec 15, 5:30 PM"
    )
  })

  it.each([
    ["2026-12-12T04:00:00Z", "Due Dec 15, 5:30 PM (3 days left)"],
    ["2026-12-13T04:00:00Z", "Due Dec 15, 5:30 PM (2 days left)"],
    ["2026-12-14T04:00:00Z", "Due Dec 15, 5:30 PM (1 day left)"],
    ["2026-12-15T00:30:00Z", "Due Dec 15, 5:30 PM (last day)"],
  ])("at %s reads %s", (now, expected) => {
    expect(dueLine(CLOSES, new Date(now))).toBe(expected)
  })

  it("counts Manila calendar days, not 24-hour spans", () => {
    // 11:30 PM Manila on Dec 14 is one calendar day before the close.
    expect(dueLine(CLOSES, new Date("2026-12-14T15:30:00Z"))).toContain(
      "(1 day left)"
    )
  })
})

describe("windowLine and isWindowOpen", () => {
  it("says uploads open soon with no window", () => {
    expect(windowLine(null, null, new Date())).toBe("Uploads open soon.")
  })

  it("names the opening and the closing in Manila time", () => {
    expect(windowLine(OPENS, CLOSES, new Date("2026-11-20T00:00:00Z"))).toBe(
      "Uploads open Dec 1, 8:00 AM."
    )
    expect(windowLine(OPENS, CLOSES, new Date("2026-12-20T00:00:00Z"))).toBe(
      "Uploads closed Dec 15. Missed it? Message the Editorial Board."
    )
  })

  it("is open from opens_at up to, not including, closes_at", () => {
    expect(isWindowOpen(OPENS, CLOSES, new Date(OPENS))).toBe(true)
    expect(isWindowOpen(OPENS, CLOSES, new Date(CLOSES))).toBe(false)
    expect(isWindowOpen(null, null, new Date())).toBe(false)
  })

  it("formats a day and time", () => {
    expect(dayAndTime(OPENS)).toBe("Dec 1, 8:00 AM")
  })
})
