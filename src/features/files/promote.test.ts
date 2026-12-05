import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { docx, jpeg, pdf } from "./__fixtures__/documents"
import { DOCX_TYPE, PDF_TYPE } from "./limits"

const {
  after,
  createClient,
  downloadStaged,
  markValidated,
  maybeSingle,
  recordErrorEvent,
  removeObjects,
  stagedSize,
  storeValidated,
} = vi.hoisted(() => {
  const maybeSingle = vi.fn()
  const eq = vi.fn(() => ({ maybeSingle }))
  const select = vi.fn(() => ({ eq }))
  return {
    after: vi.fn<(task: () => unknown) => void>(),
    createClient: vi.fn(async () => ({ from: () => ({ select }) })),
    downloadStaged: vi.fn(),
    markValidated: vi.fn(),
    maybeSingle,
    recordErrorEvent: vi.fn(async () => {}),
    removeObjects: vi.fn(async () => true),
    stagedSize: vi.fn(),
    storeValidated: vi.fn(),
  }
})

vi.mock("@/lib/supabase/server", () => ({ createClient }))
vi.mock("next/server", () => ({ after }))
vi.mock("@/lib/record-error-event", () => ({ recordErrorEvent }))
vi.mock("./storage", () => ({
  downloadStaged,
  markValidated,
  removeObjects,
  stagedSize,
  stagingPath: (id: string) => `staging/${id}`,
  storeValidated,
}))

import { deleteStoredFile, discardUpload, promoteUpload } from "./promote"

const ID = "11111111-1111-4111-8111-111111111111"
const PATH = `term/owner/${ID}.pdf`

function intent(over: Record<string, unknown> = {}) {
  return {
    id: ID,
    status: "authorized",
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    declared_size: 1_000_000,
    declared_type: PDF_TYPE,
    ...over,
  }
}

beforeEach(() => {
  maybeSingle.mockResolvedValue({ data: intent(), error: null })
  stagedSize.mockResolvedValue(pdf().length)
  downloadStaged.mockResolvedValue(pdf())
  markValidated.mockResolvedValue({ path: PATH })
  storeValidated.mockResolvedValue(true)
})

afterEach(() => {
  vi.clearAllMocks()
})

describe("promoteUpload", () => {
  it("validates the bytes, marks the intent and stores them at the derived path", async () => {
    expect(await promoteUpload(ID)).toEqual({ ok: true, path: PATH })
    expect(markValidated).toHaveBeenCalledWith(ID, PDF_TYPE, pdf().length)
    expect(storeValidated).toHaveBeenCalledWith(PATH, pdf(), PDF_TYPE)
    expect(removeObjects).not.toHaveBeenCalled()
  })

  it("stores a DOCX with the DOCX type", async () => {
    const bytes = docx()
    maybeSingle.mockResolvedValue({
      data: intent({ declared_type: DOCX_TYPE }),
      error: null,
    })
    stagedSize.mockResolvedValue(bytes.length)
    downloadStaged.mockResolvedValue(bytes)
    markValidated.mockResolvedValue({ path: `term/owner/${ID}.docx` })

    expect(await promoteUpload(ID)).toMatchObject({ ok: true })
    expect(storeValidated).toHaveBeenCalledWith(
      `term/owner/${ID}.docx`,
      bytes,
      DOCX_TYPE
    )
  })

  it.each([
    ["no intent", { data: null, error: null }],
    [
      "a validated intent",
      { data: intent({ status: "validated" }), error: null },
    ],
  ])("refuses %s as not found, touching nothing", async (_name, result) => {
    maybeSingle.mockResolvedValue(result)

    expect(await promoteUpload(ID)).toEqual({
      ok: false,
      code: "files.not_found",
    })
    expect(stagedSize).not.toHaveBeenCalled()
    expect(removeObjects).not.toHaveBeenCalled()
  })

  it("refuses an expired intent as not found and deletes its staging object", async () => {
    maybeSingle.mockResolvedValue({
      data: intent({ expires_at: new Date(Date.now() - 1000).toISOString() }),
      error: null,
    })

    expect(await promoteUpload(ID)).toEqual({
      ok: false,
      code: "files.not_found",
    })
    expect(stagedSize).not.toHaveBeenCalled()
    expect(removeObjects).toHaveBeenCalledWith([`staging/${ID}`])
  })

  it("throws when the intent read fails", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { message: "down" } })
    await expect(promoteUpload(ID)).rejects.toThrow("promoteUpload")
  })

  it("says not found when nothing was uploaded", async () => {
    stagedSize.mockResolvedValue(null)
    expect(await promoteUpload(ID)).toEqual({
      ok: false,
      code: "files.not_found",
    })
  })

  it("refuses an object over 10 MB before downloading it, and deletes it", async () => {
    stagedSize.mockResolvedValue(11 * 1024 * 1024)

    expect(await promoteUpload(ID)).toEqual({
      ok: false,
      code: "files.too_big",
    })
    expect(downloadStaged).not.toHaveBeenCalled()
    expect(removeObjects).toHaveBeenCalledWith([`staging/${ID}`])
  })

  it("refuses more bytes than were declared", async () => {
    maybeSingle.mockResolvedValue({
      data: intent({ declared_size: 10 }),
      error: null,
    })

    expect(await promoteUpload(ID)).toEqual({
      ok: false,
      code: "files.not_document",
    })
    expect(downloadStaged).not.toHaveBeenCalled()
    expect(removeObjects).toHaveBeenCalledWith([`staging/${ID}`])
  })

  it("deletes staging and promotes nothing for a spoofed file", async () => {
    downloadStaged.mockResolvedValue(jpeg())
    stagedSize.mockResolvedValue(jpeg().length)

    expect(await promoteUpload(ID)).toEqual({
      ok: false,
      code: "files.not_document",
    })
    expect(markValidated).not.toHaveBeenCalled()
    expect(storeValidated).not.toHaveBeenCalled()
    expect(removeObjects).toHaveBeenCalledWith([`staging/${ID}`])
  })

  it("passes the unsafe Word code through", async () => {
    const { docxWithMacros } = await import("./__fixtures__/documents")
    const bytes = docxWithMacros()
    maybeSingle.mockResolvedValue({
      data: intent({ declared_type: DOCX_TYPE }),
      error: null,
    })
    stagedSize.mockResolvedValue(bytes.length)
    downloadStaged.mockResolvedValue(bytes)

    expect(await promoteUpload(ID)).toEqual({
      ok: false,
      code: "files.unsafe_docx",
    })
    expect(removeObjects).toHaveBeenCalledWith([`staging/${ID}`])
  })

  it("deletes staging when the database refuses to mark it", async () => {
    markValidated.mockResolvedValue({ error: { message: "files.not_found" } })

    expect(await promoteUpload(ID)).toEqual({
      ok: false,
      code: "files.not_found",
    })
    expect(storeValidated).not.toHaveBeenCalled()
    expect(removeObjects).toHaveBeenCalledWith([`staging/${ID}`])
    expect(after).not.toHaveBeenCalled()
  })

  it("records an unexpected mark error and falls back", async () => {
    markValidated.mockResolvedValue({ error: { message: "boom" } })

    expect(await promoteUpload(ID)).toEqual({
      ok: false,
      code: "files.upload_failed",
    })
    expect(after).toHaveBeenCalledOnce()
  })

  it("records a failed download or store, and deletes staging", async () => {
    downloadStaged.mockResolvedValue(null)
    expect(await promoteUpload(ID)).toEqual({
      ok: false,
      code: "files.upload_failed",
    })

    downloadStaged.mockResolvedValue(pdf())
    storeValidated.mockResolvedValue(false)
    expect(await promoteUpload(ID)).toEqual({
      ok: false,
      code: "files.upload_failed",
    })
    expect(after).toHaveBeenCalledTimes(2)
    expect(removeObjects).toHaveBeenCalledTimes(2)
  })
})

describe("discardUpload", () => {
  it("deletes staging, and the promoted object when given", async () => {
    await discardUpload(ID)
    expect(removeObjects).toHaveBeenLastCalledWith([`staging/${ID}`])
    await discardUpload(ID, PATH)
    expect(removeObjects).toHaveBeenLastCalledWith([`staging/${ID}`, PATH])
  })
})

describe("deleteStoredFile", () => {
  it("removes the one object", async () => {
    expect(await deleteStoredFile("a/b.pdf")).toBe(true)
    expect(removeObjects).toHaveBeenCalledWith(["a/b.pdf"])
    expect(after).not.toHaveBeenCalled()
  })

  it("records a storage fault after the response when it can't", async () => {
    removeObjects.mockResolvedValueOnce(false)

    expect(await deleteStoredFile("a/b.pdf")).toBe(false)
    expect(after).toHaveBeenCalledOnce()
  })
})
