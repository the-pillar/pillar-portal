import { afterEach, describe, expect, it, vi } from "vitest"

const {
  after,
  createClient,
  createSignedReadUrl,
  deleteStoredFile,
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
    createSignedReadUrl: vi.fn(),
    deleteStoredFile: vi.fn(async () => true),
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
vi.mock("@/features/files", () => ({
  createSignedReadUrl,
  deleteStoredFile,
  discardUpload,
  DOCX_TYPE:
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  promoteUpload,
}))

import {
  acceptReportAction,
  createTermAction,
  finalizeReportUploadAction,
  openReportFileAction,
  replaceReportFileAction,
  sendBackReportAction,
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

describe("replaceReportFileAction", () => {
  const UPLOAD = "11111111-1111-4111-8111-111111111111"
  const REPORT = "22222222-2222-4222-8222-222222222222"
  const NEW_PATH = `term/owner/${UPLOAD}.pdf`
  const OLD_PATH = "term/owner/old.pdf"
  const TARGET = { reportId: REPORT, fileVersion: 3 }

  function before(over: Record<string, unknown> = {}) {
    rereadReport.mockResolvedValueOnce({
      data: { file_path: OLD_PATH, file_version: 3, ...over },
      error: null,
    })
  }

  it("promotes, records with the version, then deletes the old object and revalidates", async () => {
    before()
    promoteUpload.mockResolvedValue({ ok: true, path: NEW_PATH })
    rpc.mockResolvedValue({ data: REPORT, error: null })

    expect(await replaceReportFileAction(TARGET, UPLOAD)).toEqual({ ok: true })
    expect(rpc).toHaveBeenCalledWith("record_report_file", {
      upload_id: UPLOAD,
      expected_file_version: 3,
    })
    expect(discardUpload).toHaveBeenCalledWith(UPLOAD)
    expect(deleteStoredFile).toHaveBeenCalledWith(OLD_PATH)
    expect(revalidatePath).toHaveBeenCalledWith("/(member)/dashboard", "layout")
    // The old object goes only after the record.
    expect(rpc.mock.invocationCallOrder[0]).toBeLessThan(
      deleteStoredFile.mock.invocationCallOrder[0]
    )
  })

  it("keeps the old object when the record is refused as stale, and deletes the new ones", async () => {
    before()
    promoteUpload.mockResolvedValue({ ok: true, path: NEW_PATH })
    rpc.mockResolvedValue({ data: null, error: { message: "reports.stale" } })
    rereadReport.mockResolvedValueOnce({ data: null, error: null })

    expect(await replaceReportFileAction(TARGET, UPLOAD)).toEqual({
      ok: false,
      code: "reports.stale",
    })
    expect(discardUpload).toHaveBeenCalledWith(UPLOAD, NEW_PATH)
    expect(deleteStoredFile).not.toHaveBeenCalled()
    expect(after).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it("keeps the old object and records an unexpected fault", async () => {
    before()
    promoteUpload.mockResolvedValue({ ok: true, path: NEW_PATH })
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } })
    rereadReport.mockResolvedValueOnce({ data: null, error: null })

    expect(await replaceReportFileAction(TARGET, UPLOAD)).toEqual({
      ok: false,
      code: "files.upload_failed",
    })
    expect(deleteStoredFile).not.toHaveBeenCalled()
    expect(discardUpload).toHaveBeenCalledWith(UPLOAD, NEW_PATH)
    expect(after).toHaveBeenCalledOnce()
  })

  it("returns a failed promotion's code without recording or deleting", async () => {
    before()
    promoteUpload.mockResolvedValue({ ok: false, code: "files.not_document" })

    expect(await replaceReportFileAction(TARGET, UPLOAD)).toEqual({
      ok: false,
      code: "files.not_document",
    })
    expect(rpc).not.toHaveBeenCalled()
    expect(deleteStoredFile).not.toHaveBeenCalled()
  })

  it("treats a lost response as success and still deletes the old object", async () => {
    before()
    promoteUpload.mockResolvedValue({ ok: true, path: NEW_PATH })
    rpc.mockResolvedValue({ data: null, error: { message: "fetch failed" } })
    rereadReport.mockResolvedValueOnce({ data: { id: REPORT }, error: null })

    expect(await replaceReportFileAction(TARGET, UPLOAD)).toEqual({ ok: true })
    expect(discardUpload).toHaveBeenCalledOnce()
    expect(deleteStoredFile).toHaveBeenCalledWith(OLD_PATH)
  })

  it("keeps the new object when the re-read fails", async () => {
    before()
    promoteUpload.mockResolvedValue({ ok: true, path: NEW_PATH })
    rpc.mockResolvedValue({ data: null, error: { message: "fetch failed" } })
    rereadReport.mockResolvedValueOnce({
      data: null,
      error: { message: "down" },
    })

    expect(await replaceReportFileAction(TARGET, UPLOAD)).toMatchObject({
      ok: false,
    })
    expect(discardUpload).not.toHaveBeenCalled()
    expect(deleteStoredFile).not.toHaveBeenCalled()
  })

  it("does not delete a path whose version isn't the one replaced", async () => {
    before({ file_version: 4 })
    promoteUpload.mockResolvedValue({ ok: true, path: NEW_PATH })
    rpc.mockResolvedValue({ data: REPORT, error: null })

    expect(await replaceReportFileAction(TARGET, UPLOAD)).toEqual({ ok: true })
    expect(deleteStoredFile).not.toHaveBeenCalled()
  })

  it("does not delete when the record replaced a different report", async () => {
    before()
    promoteUpload.mockResolvedValue({ ok: true, path: NEW_PATH })
    rpc.mockResolvedValue({
      data: "33333333-3333-4333-8333-333333333333",
      error: null,
    })

    expect(await replaceReportFileAction(TARGET, UPLOAD)).toEqual({ ok: true })
    expect(deleteStoredFile).not.toHaveBeenCalled()
  })

  it("answers a malformed target or upload without calling anything", async () => {
    for (const [target, upload] of [
      [{ reportId: "x", fileVersion: 1 }, UPLOAD],
      [{ reportId: REPORT, fileVersion: 0 }, UPLOAD],
      [TARGET, "nope"],
    ]) {
      expect(await replaceReportFileAction(target, upload)).toEqual({
        ok: false,
        code: "files.not_found",
      })
    }
    expect(promoteUpload).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe("openReportFileAction", () => {
  const REPORT = "22222222-2222-4222-8222-222222222222"
  const DOCX =
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

  it("mints a URL for a PDF that opens in the tab (no download name)", async () => {
    rereadReport.mockResolvedValue({
      data: {
        file_path: "p.pdf",
        file_name: "r.pdf",
        file_mime: "application/pdf",
      },
      error: null,
    })
    createSignedReadUrl.mockResolvedValue("https://signed/1")

    expect(await openReportFileAction(REPORT)).toEqual({
      ok: true,
      url: "https://signed/1",
    })
    expect(createSignedReadUrl).toHaveBeenCalledWith("p.pdf", undefined)
  })

  it("makes a PDF an attachment under its own name when the admin table asks for one", async () => {
    rereadReport.mockResolvedValue({
      data: {
        file_path: "p.pdf",
        file_name: "r.pdf",
        file_mime: "application/pdf",
      },
      error: null,
    })
    createSignedReadUrl.mockResolvedValue("https://signed/1")

    await openReportFileAction(REPORT, true)

    expect(createSignedReadUrl).toHaveBeenCalledWith("p.pdf", "r.pdf")
  })

  it("makes a DOCX an attachment under its own name, and mints a URL per call", async () => {
    rereadReport.mockResolvedValue({
      data: { file_path: "p.docx", file_name: "r.docx", file_mime: DOCX },
      error: null,
    })
    createSignedReadUrl
      .mockResolvedValueOnce("https://signed/1")
      .mockResolvedValueOnce("https://signed/2")

    const first = await openReportFileAction(REPORT)
    const second = await openReportFileAction(REPORT)

    expect(createSignedReadUrl).toHaveBeenCalledTimes(2)
    expect(createSignedReadUrl).toHaveBeenCalledWith("p.docx", "r.docx")
    expect(first).toEqual({ ok: true, url: "https://signed/1" })
    expect(second).toEqual({ ok: true, url: "https://signed/2" })
  })

  it("says it couldn't open when there is no report, unrecorded", async () => {
    rereadReport.mockResolvedValue({ data: null, error: null })

    expect(await openReportFileAction(REPORT)).toEqual({
      ok: false,
      code: "reports.open_failed",
    })
    expect(createSignedReadUrl).not.toHaveBeenCalled()
    expect(after).not.toHaveBeenCalled()
  })

  it("records a failed read or a refused signature, and a malformed id isn't recorded", async () => {
    rereadReport.mockResolvedValue({ data: null, error: { message: "down" } })
    expect(await openReportFileAction(REPORT)).toMatchObject({ ok: false })
    expect(after).toHaveBeenCalledTimes(1)

    rereadReport.mockResolvedValue({
      data: { file_path: "p", file_name: "n", file_mime: "application/pdf" },
      error: null,
    })
    createSignedReadUrl.mockResolvedValue(null)
    expect(await openReportFileAction(REPORT)).toEqual({
      ok: false,
      code: "reports.open_failed",
    })
    expect(after).toHaveBeenCalledTimes(2)

    expect(await openReportFileAction("nope")).toMatchObject({ ok: false })
    expect(after).toHaveBeenCalledTimes(2)
  })
})

const REPORT = "00000000-0000-4000-8000-000000000001"

describe("acceptReportAction", () => {
  it("calls accept_report with the version and revalidates both areas", async () => {
    rpc.mockResolvedValue({ data: null, error: null })

    expect(
      await acceptReportAction({ reportId: REPORT, fileVersion: 2 })
    ).toEqual({ ok: true })
    expect(rpc).toHaveBeenCalledWith("accept_report", {
      report_id: REPORT,
      expected_file_version: 2,
    })
    expect(revalidatePath).toHaveBeenCalledWith("/(admin)/admin", "layout")
    expect(revalidatePath).toHaveBeenCalledWith("/(member)/dashboard", "layout")
  })

  it("answers a malformed input without calling", async () => {
    expect(await acceptReportAction({ reportId: "x", fileVersion: 1 })).toEqual(
      {
        ok: false,
        code: "reports.save_failed",
      }
    )
    expect(rpc).not.toHaveBeenCalled()
  })

  it.each(["reports.stale", "reports.not_reviewable", "reports.own_report"])(
    "returns %s as is, unrecorded and without revalidating",
    async (code) => {
      rpc.mockResolvedValue({ data: null, error: { message: code } })

      expect(
        await acceptReportAction({ reportId: REPORT, fileVersion: 1 })
      ).toEqual({ ok: false, code })
      expect(after).not.toHaveBeenCalled()
      expect(revalidatePath).not.toHaveBeenCalled()
    }
  )

  it("maps an unknown fault to save_failed and records it", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } })

    expect(
      await acceptReportAction({ reportId: REPORT, fileVersion: 1 })
    ).toEqual({ ok: false, code: "reports.save_failed" })
    expect(after).toHaveBeenCalledTimes(1)
  })
})

describe("sendBackReportAction", () => {
  it("calls send_back_report with the trimmed note and revalidates both areas", async () => {
    rpc.mockResolvedValue({ data: null, error: null })

    expect(
      await sendBackReportAction({
        reportId: REPORT,
        fileVersion: 3,
        note: "  Missing: signature ",
      })
    ).toEqual({ ok: true })
    expect(rpc).toHaveBeenCalledWith("send_back_report", {
      report_id: REPORT,
      note: "Missing: signature",
      expected_file_version: 3,
    })
    expect(revalidatePath).toHaveBeenCalledWith("/(admin)/admin", "layout")
    expect(revalidatePath).toHaveBeenCalledWith("/(member)/dashboard", "layout")
  })

  it("answers a blank or over-long note without calling", async () => {
    for (const note of ["  ", "x".repeat(5001)]) {
      expect(
        await sendBackReportAction({ reportId: REPORT, fileVersion: 1, note })
      ).toEqual({ ok: false, code: "reports.invalid_note" })
    }
    expect(rpc).not.toHaveBeenCalled()
  })

  it("returns a refusal's code as is and records an unknown fault", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "reports.stale" } })
    const input = { reportId: REPORT, fileVersion: 1, note: "n" }
    expect(await sendBackReportAction(input)).toEqual({
      ok: false,
      code: "reports.stale",
    })
    expect(after).not.toHaveBeenCalled()

    rpc.mockResolvedValue({ data: null, error: { message: "boom" } })
    expect(await sendBackReportAction(input)).toEqual({
      ok: false,
      code: "reports.save_failed",
    })
    expect(after).toHaveBeenCalledTimes(1)
  })
})
