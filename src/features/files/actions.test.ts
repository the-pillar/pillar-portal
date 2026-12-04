import { afterEach, describe, expect, it, vi } from "vitest"

const { after, createClient, createStagingUpload, recordErrorEvent, rpc } =
  vi.hoisted(() => {
    const rpc = vi.fn()
    return {
      after: vi.fn<(task: () => unknown) => void>(),
      createClient: vi.fn(async () => ({ rpc })),
      createStagingUpload: vi.fn(),
      recordErrorEvent: vi.fn(async () => {}),
      rpc,
    }
  })

vi.mock("@/lib/supabase/server", () => ({ createClient }))
vi.mock("next/server", () => ({ after }))
vi.mock("@/lib/record-error-event", () => ({ recordErrorEvent }))
vi.mock("./storage", () => ({ createStagingUpload }))

import { startUploadAction } from "./actions"
import { PDF_TYPE } from "./limits"

afterEach(() => {
  vi.clearAllMocks()
})

const INPUT = {
  purpose: "report",
  fileName: "report.pdf",
  size: 3_000_000,
  type: PDF_TYPE,
}
const ID = "11111111-1111-4111-8111-111111111111"

describe("startUploadAction", () => {
  it("authorizes, then returns the id and the signed URL", async () => {
    rpc.mockResolvedValue({ data: ID, error: null })
    createStagingUpload.mockResolvedValue({ signedUrl: "https://s/sign" })

    expect(await startUploadAction(INPUT)).toEqual({
      ok: true,
      data: { uploadId: ID, signedUrl: "https://s/sign" },
    })
    expect(rpc).toHaveBeenCalledWith("authorize_upload", {
      purpose: "report",
      declared_size: 3_000_000,
      declared_type: PDF_TYPE,
      file_name: "report.pdf",
    })
    expect(createStagingUpload).toHaveBeenCalledWith(ID)
  })

  it("answers a bad size or type without calling", async () => {
    expect(await startUploadAction({ ...INPUT, size: 20_000_000 })).toEqual({
      ok: false,
      code: "files.too_big",
    })
    expect(await startUploadAction({ ...INPUT, type: "image/jpeg" })).toEqual({
      ok: false,
      code: "files.wrong_type",
    })
    expect(await startUploadAction("nope")).toEqual({
      ok: false,
      code: "files.upload_failed",
    })
    expect(rpc).not.toHaveBeenCalled()
    expect(after).not.toHaveBeenCalled()
  })

  it.each([
    "auth.not_active",
    "files.budget_full",
    "reports.window_closed",
    "reports.exists",
  ])("returns %s as is, unrecorded", async (code) => {
    rpc.mockResolvedValue({ data: null, error: { message: code } })

    expect(await startUploadAction(INPUT)).toEqual({ ok: false, code })
    expect(createStagingUpload).not.toHaveBeenCalled()
    expect(after).not.toHaveBeenCalled()
  })

  it("records an unexpected database error and returns the fallback", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } })

    expect(await startUploadAction(INPUT)).toEqual({
      ok: false,
      code: "files.upload_failed",
    })
    after.mock.calls[0]?.[0]()
    expect(recordErrorEvent).toHaveBeenCalledOnce()
  })

  it("records a Storage failure to sign and returns the fallback", async () => {
    rpc.mockResolvedValue({ data: ID, error: null })
    createStagingUpload.mockResolvedValue(null)

    expect(await startUploadAction(INPUT)).toEqual({
      ok: false,
      code: "files.upload_failed",
    })
    after.mock.calls[0]?.[0]()
    expect(recordErrorEvent).toHaveBeenCalledOnce()
  })
})
