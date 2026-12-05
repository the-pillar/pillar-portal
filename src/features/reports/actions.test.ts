import { afterEach, describe, expect, it, vi } from "vitest"

const {
  after,
  createClient,
  discardUpload,
  promoteUpload,
  recordErrorEvent,
  revalidatePath,
  rereadReport,
  rpc,
} = vi.hoisted(() => {
  const rpc = vi.fn()
  const rereadReport = vi.fn()
  return {
    rereadReport,
    after: vi.fn<(task: () => unknown) => void>(),
    createClient: vi.fn(async () => ({
      rpc,
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: rereadReport }) }),
      }),
    })),
    discardUpload: vi.fn(async () => {}),
    promoteUpload: vi.fn(),
    recordErrorEvent: vi.fn(async () => {}),
    revalidatePath: vi.fn(),
    rpc,
  }
})

vi.mock("@/lib/supabase/server", () => ({ createClient }))
vi.mock("next/cache", () => ({ revalidatePath }))
vi.mock("next/server", () => ({ after }))
vi.mock("@/lib/record-error-event", () => ({ recordErrorEvent }))
vi.mock("@/features/files", () => ({ discardUpload, promoteUpload }))

import {
  createTermAction,
  finalizeReportUploadAction,
  setReportWindowAction,
} from "./actions"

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

describe("finalizeReportUploadAction", () => {
  const ID = "11111111-1111-4111-8111-111111111111"
  const PATH = `term/owner/${ID}.pdf`

  it("promotes, records, deletes staging and revalidates the member area", async () => {
    promoteUpload.mockResolvedValue({ ok: true, path: PATH })
    rpc.mockResolvedValue({ data: "report-id", error: null })

    expect(await finalizeReportUploadAction(ID)).toEqual({ ok: true })
    expect(promoteUpload).toHaveBeenCalledWith(ID)
    expect(rpc).toHaveBeenCalledWith("record_report_file", { upload_id: ID })
    expect(discardUpload).toHaveBeenCalledWith(ID)
    expect(revalidatePath).toHaveBeenCalledWith("/(member)/dashboard", "layout")
  })

  it("answers a malformed id without promoting", async () => {
    expect(await finalizeReportUploadAction("nope")).toEqual({
      ok: false,
      code: "files.not_found",
    })
    expect(promoteUpload).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  it("returns a failed promotion's code and records nothing", async () => {
    promoteUpload.mockResolvedValue({ ok: false, code: "files.not_document" })

    expect(await finalizeReportUploadAction(ID)).toEqual({
      ok: false,
      code: "files.not_document",
    })
    expect(rpc).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it.each(["reports.window_closed", "reports.exists", "files.not_found"])(
    "deletes both objects when record_report_file raises %s and no report holds the file",
    async (code) => {
      promoteUpload.mockResolvedValue({ ok: true, path: PATH })
      rpc.mockResolvedValue({ data: null, error: { message: code } })
      rereadReport.mockResolvedValue({ data: null, error: null })

      expect(await finalizeReportUploadAction(ID)).toEqual({ ok: false, code })
      expect(discardUpload).toHaveBeenCalledWith(ID, PATH)
      expect(after).not.toHaveBeenCalled()
      expect(revalidatePath).not.toHaveBeenCalled()
    }
  )

  it("deletes both objects and records an unexpected fault", async () => {
    promoteUpload.mockResolvedValue({ ok: true, path: PATH })
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } })
    rereadReport.mockResolvedValue({ data: null, error: null })

    expect(await finalizeReportUploadAction(ID)).toEqual({
      ok: false,
      code: "files.upload_failed",
    })
    expect(discardUpload).toHaveBeenCalledWith(ID, PATH)
    expect(after).toHaveBeenCalledOnce()
  })

  it("treats a lost response as success when a report holds the file", async () => {
    promoteUpload.mockResolvedValue({ ok: true, path: PATH })
    rpc.mockResolvedValue({ data: null, error: { message: "fetch failed" } })
    rereadReport.mockResolvedValue({ data: { id: "r" }, error: null })

    expect(await finalizeReportUploadAction(ID)).toEqual({ ok: true })
    expect(discardUpload).toHaveBeenCalledOnce()
    expect(discardUpload).toHaveBeenCalledWith(ID)
    expect(revalidatePath).toHaveBeenCalledWith("/(member)/dashboard", "layout")
  })

  it("keeps the promoted object when the re-read fails", async () => {
    promoteUpload.mockResolvedValue({ ok: true, path: PATH })
    rpc.mockResolvedValue({ data: null, error: { message: "fetch failed" } })
    rereadReport.mockResolvedValue({ data: null, error: { message: "down" } })

    expect(await finalizeReportUploadAction(ID)).toEqual({
      ok: false,
      code: "files.upload_failed",
    })
    expect(discardUpload).not.toHaveBeenCalled()
  })
})
