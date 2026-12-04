import { afterEach, describe, expect, it, vi } from "vitest"

const { createClient, maybeSingle, rpc } = vi.hoisted(() => {
  const maybeSingle = vi.fn()
  const second = { maybeSingle }
  const first = { eq: vi.fn(() => second) }
  const select = vi.fn(() => ({ eq: vi.fn(() => first) }))
  const rpc = vi.fn()
  return {
    createClient: vi.fn(async () => ({
      from: () => ({ select }),
      rpc,
    })),
    maybeSingle,
    rpc,
  }
})

vi.mock("@/lib/supabase/server", () => ({ createClient }))

import { canCreateReport, getMyReport } from "./queries"

afterEach(() => vi.clearAllMocks())

describe("getMyReport", () => {
  it("maps the row", async () => {
    maybeSingle.mockResolvedValue({
      data: {
        id: "r",
        file_name: "a.pdf",
        status: "submitted",
        submitted_at: "2026-12-01T00:00:00Z",
      },
      error: null,
    })
    expect(await getMyReport("t", "m")).toEqual({
      id: "r",
      fileName: "a.pdf",
      status: "submitted",
      submittedAt: "2026-12-01T00:00:00Z",
    })
  })

  it("is null with no report, and throws on a failed read", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null })
    expect(await getMyReport("t", "m")).toBeNull()
    maybeSingle.mockResolvedValue({ data: null, error: { message: "down" } })
    await expect(getMyReport("t", "m")).rejects.toThrow("getMyReport")
  })
})

describe("canCreateReport", () => {
  it("is what can_create_report says, and throws on an error", async () => {
    rpc.mockResolvedValue({ data: true, error: null })
    expect(await canCreateReport()).toBe(true)
    expect(rpc).toHaveBeenCalledWith("can_create_report")
    rpc.mockResolvedValue({ data: false, error: null })
    expect(await canCreateReport()).toBe(false)
    rpc.mockResolvedValue({ data: null, error: { message: "down" } })
    await expect(canCreateReport()).rejects.toThrow("canCreateReport")
  })
})
