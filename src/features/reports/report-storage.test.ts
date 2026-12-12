import { describe, expect, it } from "vitest"

import type { ReportStorage } from "./queries"
import { storageFilling, storageLine, storagePercent } from "./report-storage"

const MB = 1024 * 1024
const storage = (
  usedMb: number,
  reports: number,
  average = 4 * MB
): ReportStorage => ({
  usedBytes: usedMb * MB,
  limitBytes: 400 * MB,
  storedReports: reports,
  averageBytes: average,
})

describe("storageLine", () => {
  it("adds the estimate from 10 stored reports", () => {
    expect(storageLine(storage(212, 10))).toEqual({
      used: "212 / 400 MB",
      estimate: "about 47 more reports at the current average",
    })
  })

  it("drops the estimate under 10 reports", () => {
    expect(storageLine(storage(212, 9))).toEqual({
      used: "212 / 400 MB",
      estimate: null,
    })
  })

  it("never goes below none left, and says one report in the singular", () => {
    expect(storageLine(storage(400, 12)).estimate).toBe(
      "about 0 more reports at the current average"
    )
    expect(storageLine(storage(396, 12)).estimate).toBe(
      "about 1 more report at the current average"
    )
  })

  it("has no estimate without an average", () => {
    expect(storageLine(storage(100, 12, 0)).estimate).toBeNull()
  })
})

describe("storageFilling", () => {
  it("turns on at 80%", () => {
    expect(storageFilling(storage(319, 12))).toBe(false)
    expect(storageFilling(storage(320, 12))).toBe(true)
  })

  it("is the share used", () => {
    expect(storagePercent(storage(100, 0))).toBe(25)
  })
})
