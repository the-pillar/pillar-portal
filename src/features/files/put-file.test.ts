// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"

import { putFile } from "./put-file"

class FakeXhr {
  static last: FakeXhr
  headers: Record<string, string> = {}
  method = ""
  url = ""
  body: unknown
  status = 200
  upload: { onprogress: ((e: unknown) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  ontimeout: (() => void) | null = null
  constructor() {
    FakeXhr.last = this
  }
  open(method: string, url: string) {
    this.method = method
    this.url = url
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }
  send(body: unknown) {
    this.body = body
  }
}

afterEach(() => vi.unstubAllGlobals())

describe("putFile", () => {
  it("PUTs the raw file with the storage-js headers and reports progress", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const blob = new Blob(["x"])
    const progress = vi.fn()

    const done = putFile(
      "https://s/sign?token=t",
      blob,
      "application/pdf",
      progress
    )
    const xhr = FakeXhr.last
    expect(xhr.method).toBe("PUT")
    expect(xhr.url).toBe("https://s/sign?token=t")
    expect(xhr.headers).toEqual({
      "x-upsert": "false",
      "content-type": "application/pdf",
      "cache-control": "max-age=3600",
    })
    expect(xhr.body).toBe(blob)

    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 })
    expect(progress).toHaveBeenCalledWith(25)
    xhr.onload?.()
    expect(await done).toBe("ok")
  })

  it("maps a non-2xx response to failed", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const done = putFile("u", new Blob(), "t", () => {})
    FakeXhr.last.status = 409
    FakeXhr.last.onload?.()
    expect(await done).toBe("failed")
  })

  it.each(["onerror", "onabort", "ontimeout"] as const)(
    "maps %s to stopped",
    async (hook) => {
      vi.stubGlobal("XMLHttpRequest", FakeXhr)
      const done = putFile("u", new Blob(), "t", () => {})
      FakeXhr.last[hook]?.()
      expect(await done).toBe("stopped")
    }
  )
})
