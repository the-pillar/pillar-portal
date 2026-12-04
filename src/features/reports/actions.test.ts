import { afterEach, describe, expect, it, vi } from "vitest"

const { after, createClient, recordErrorEvent, revalidatePath, rpc } =
  vi.hoisted(() => {
    const rpc = vi.fn()
    return {
      after: vi.fn<(task: () => unknown) => void>(),
      createClient: vi.fn(async () => ({ rpc })),
      recordErrorEvent: vi.fn(async () => {}),
      revalidatePath: vi.fn(),
      rpc,
    }
  })

vi.mock("@/lib/supabase/server", () => ({ createClient }))
vi.mock("next/cache", () => ({ revalidatePath }))
vi.mock("next/server", () => ({ after }))
vi.mock("@/lib/record-error-event", () => ({ recordErrorEvent }))

import { createTermAction, setReportWindowAction } from "./actions"

afterEach(() => {
  vi.clearAllMocks()
})

const TERM = { academicYear: "2026-2027", semester: "1st_sem" }

describe("createTermAction", () => {
  it("calls create_term and revalidates the admin area", async () => {
    rpc.mockResolvedValue({ data: "id", error: null })

    expect(await createTermAction(TERM)).toEqual({ ok: true })
    expect(rpc).toHaveBeenCalledWith("create_term", {
      academic_year: "2026-2027",
      semester: "1st_sem",
    })
    expect(revalidatePath).toHaveBeenCalledWith("/(admin)/admin", "layout")
  })

  it("answers a bad year without calling", async () => {
    expect(
      await createTermAction({ academicYear: "2026-2028", semester: "1st_sem" })
    ).toEqual({ ok: false, code: "reports.invalid_year" })
    expect(
      await createTermAction({ academicYear: "2026-2027", semester: "x" })
    ).toEqual({
      ok: false,
      code: "reports.save_failed",
    })
    expect(rpc).not.toHaveBeenCalled()
  })

  it("returns a known code as is, unrecorded", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { message: "reports.term_exists" },
    })

    expect(await createTermAction(TERM)).toEqual({
      ok: false,
      code: "reports.term_exists",
    })
    expect(after).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it("maps an unknown fault to save_failed and records it", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } })

    expect(await createTermAction(TERM)).toEqual({
      ok: false,
      code: "reports.save_failed",
    })
    expect(after).toHaveBeenCalledOnce()
  })
})

describe("setReportWindowAction", () => {
  it("stores the Philippine-time entries as UTC", async () => {
    rpc.mockResolvedValue({ data: null, error: null })

    expect(
      await setReportWindowAction({
        opensAt: "2026-12-01T08:00",
        closesAt: "2026-12-15T17:30",
      })
    ).toEqual({ ok: true })
    expect(rpc).toHaveBeenCalledWith("set_report_window", {
      opens_at: "2026-12-01T00:00:00.000Z",
      closes_at: "2026-12-15T09:30:00.000Z",
    })
    expect(revalidatePath).toHaveBeenCalledWith("/(admin)/admin", "layout")
  })

  it("answers a window that closes first without calling", async () => {
    expect(
      await setReportWindowAction({
        opensAt: "2026-12-15T08:00",
        closesAt: "2026-12-01T08:00",
      })
    ).toEqual({ ok: false, code: "reports.window_order" })
    expect(await setReportWindowAction({ opensAt: "x" })).toEqual({
      ok: false,
      code: "reports.save_failed",
    })
    expect(rpc).not.toHaveBeenCalled()
  })

  it("returns no_current_term as is", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { message: "reports.no_current_term" },
    })

    expect(
      await setReportWindowAction({
        opensAt: "2026-12-01T08:00",
        closesAt: "2026-12-15T17:00",
      })
    ).toEqual({ ok: false, code: "reports.no_current_term" })
  })
})
