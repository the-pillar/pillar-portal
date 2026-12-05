import { afterEach, describe, expect, it, vi } from "vitest"

const { bucket, rpc } = vi.hoisted(() => ({
  bucket: {
    createSignedUploadUrl: vi.fn(),
    info: vi.fn(),
    download: vi.fn(),
    upload: vi.fn(),
    remove: vi.fn(),
  },
  rpc: vi.fn(),
}))

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ storage: { from: () => bucket }, rpc }),
}))

import {
  createStagingUpload,
  downloadStaged,
  markValidated,
  removeObjects,
  stagedSize,
  stagingPath,
  storeValidated,
} from "./storage"

afterEach(() => vi.clearAllMocks())

describe("storage", () => {
  it("signs a staging URL that refuses to overwrite", async () => {
    bucket.createSignedUploadUrl.mockResolvedValue({
      data: { signedUrl: "https://s/sign", token: "t", path: "p" },
      error: null,
    })
    expect(await createStagingUpload("abc")).toEqual({
      signedUrl: "https://s/sign",
    })
    expect(bucket.createSignedUploadUrl).toHaveBeenCalledWith("staging/abc", {
      upsert: false,
    })
    bucket.createSignedUploadUrl.mockResolvedValue({
      data: null,
      error: { message: "x" },
    })
    expect(await createStagingUpload("abc")).toBeNull()
  })

  it("reads the staging size from Storage's record", async () => {
    bucket.info.mockResolvedValue({ data: { size: 12 }, error: null })
    expect(await stagedSize("abc")).toBe(12)
    expect(bucket.info).toHaveBeenCalledWith(stagingPath("abc"))
    bucket.info.mockResolvedValue({ data: null, error: { message: "x" } })
    expect(await stagedSize("abc")).toBeNull()
    bucket.info.mockResolvedValue({ data: {}, error: null })
    expect(await stagedSize("abc")).toBeNull()
  })

  it("downloads the bytes", async () => {
    bucket.download.mockResolvedValue({
      data: new Blob([new Uint8Array([1, 2, 3])]),
      error: null,
    })
    expect([...(await downloadStaged("abc"))!]).toEqual([1, 2, 3])
    bucket.download.mockResolvedValue({ data: null, error: { message: "x" } })
    expect(await downloadStaged("abc")).toBeNull()
  })

  it("stores the validated bytes with the validated type, no overwrite", async () => {
    bucket.upload.mockResolvedValue({ data: {}, error: null })
    const bytes = Buffer.from("x")
    expect(await storeValidated("t/o/i.pdf", bytes, "application/pdf")).toBe(
      true
    )
    expect(bucket.upload).toHaveBeenCalledWith("t/o/i.pdf", bytes, {
      contentType: "application/pdf",
      upsert: false,
    })
    bucket.upload.mockResolvedValue({ data: null, error: { message: "x" } })
    expect(await storeValidated("t/o/i.pdf", bytes, "application/pdf")).toBe(
      false
    )
  })

  it("removes through the Storage API, and skips an empty list", async () => {
    bucket.remove.mockResolvedValue({ data: [], error: null })
    expect(await removeObjects([])).toBe(true)
    expect(bucket.remove).not.toHaveBeenCalled()
    expect(await removeObjects(["a", "b"])).toBe(true)
    expect(bucket.remove).toHaveBeenCalledWith(["a", "b"])
  })

  it("marks an upload validated and returns the path or the error", async () => {
    rpc.mockResolvedValue({ data: "t/o/i.pdf", error: null })
    expect(await markValidated("i", "application/pdf", 9)).toEqual({
      path: "t/o/i.pdf",
    })
    expect(rpc).toHaveBeenCalledWith("mark_upload_validated", {
      upload_id: "i",
      file_mime: "application/pdf",
      file_size: 9,
    })
    rpc.mockResolvedValue({ data: null, error: { message: "files.not_found" } })
    expect(await markValidated("i", "application/pdf", 9)).toEqual({
      error: { message: "files.not_found" },
    })
  })
})
