import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { getReportSlot, ReportSlot, requireActiveMember } = vi.hoisted(() => ({
  getReportSlot: vi.fn(),
  ReportSlot: vi.fn(),
  requireActiveMember: vi.fn(),
}))

vi.mock("@/features/members", () => ({ requireActiveMember }))
vi.mock("@/features/reports", () => ({ getReportSlot, ReportSlot }))

import ReportPage, { metadata } from "./page"

beforeEach(() => {
  requireActiveMember.mockResolvedValue({ id: "m" })
  getReportSlot.mockResolvedValue({ term: null })
})

afterEach(() => vi.clearAllMocks())

describe("My report page", () => {
  it("is titled My report", () => {
    expect(metadata).toEqual({ title: "My report" })
  })

  it("checks the member before reading anything", async () => {
    requireActiveMember.mockRejectedValue(new Error("redirect"))
    await expect(ReportPage()).rejects.toThrow("redirect")
    expect(getReportSlot).not.toHaveBeenCalled()
  })

  it("reads the member's slot and hands it to the slot in page mode", async () => {
    const slot = { term: { id: "t" } }
    getReportSlot.mockResolvedValue(slot)
    const tree = (await ReportPage()) as {
      props: { children: { props: unknown }[] }
    }

    expect(getReportSlot).toHaveBeenCalledWith("m")
    const element = tree.props.children[1] as { type: unknown; props: unknown }
    expect(element.type).toBe(ReportSlot)
    expect(element.props).toEqual({ slot, mode: "page" })
  })
})
