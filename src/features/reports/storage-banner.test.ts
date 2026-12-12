import { beforeEach, describe, expect, it, vi } from "vitest"

const { getReportStorage } = vi.hoisted(() => ({ getReportStorage: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("./queries", () => ({ getReportStorage }))

import { storageBanner, storageBannerOf } from "./storage-banner"

const MB = 1024 * 1024
const storage = (usedMb: number) => ({
  usedBytes: usedMb * MB,
  limitBytes: 400 * MB,
  storedReports: 12,
  averageBytes: 4 * MB,
})
const NOW = new Date("2026-12-12T01:00:00Z")

beforeEach(() => {
  vi.clearAllMocks()
})

describe("storageBannerOf", () => {
  it("is null under 80%", () => {
    expect(storageBannerOf(storage(319), NOW)).toBeNull()
  })

  it("is an attention banner from 80%, since now", () => {
    expect(storageBannerOf(storage(320), NOW)).toEqual({
      id: "report-storage-filling",
      family: "attention",
      text: "Report storage is 80% full. Ask members to use links instead of screenshots for proof.",
      since: "2026-12-12T01:00:00.000Z",
    })
  })

  it("rounds the share down", () => {
    expect(storageBannerOf(storage(335), NOW)?.text).toContain("is 83% full")
  })
})

describe("storageBanner", () => {
  it("shows nothing to someone who gets no storage row", async () => {
    getReportStorage.mockResolvedValue(null)
    await expect(storageBanner()).resolves.toEqual([])
  })

  it("shows the banner for an admin at 80%", async () => {
    getReportStorage.mockResolvedValue(storage(330))
    await expect(storageBanner()).resolves.toHaveLength(1)
  })

  it("lets a failed read throw for the slot to record", async () => {
    getReportStorage.mockRejectedValue(new Error("boom"))
    await expect(storageBanner()).rejects.toThrow("boom")
  })
})
