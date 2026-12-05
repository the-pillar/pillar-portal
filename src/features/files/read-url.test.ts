import { afterEach, describe, expect, it, vi } from "vitest"

const { createClient, createSignedUrl, from } = vi.hoisted(() => {
  const createSignedUrl = vi.fn()
  const from = vi.fn(() => ({ createSignedUrl }))
  return {
    createClient: vi.fn(async () => ({ storage: { from } })),
    createSignedUrl,
    from,
  }
})

vi.mock("@/lib/supabase/server", () => ({ createClient }))
vi.mock("./storage", () => ({ REPORTS_BUCKET: "reports" }))

import { createSignedReadUrl } from "./read-url"

afterEach(() => vi.clearAllMocks())

describe("createSignedReadUrl", () => {
  it("signs for 60 seconds under the member's session, opening in the tab", async () => {
    createSignedUrl.mockResolvedValue({
      data: { signedUrl: "https://s/1" },
      error: null,
    })

    expect(await createSignedReadUrl("a/b.pdf")).toBe("https://s/1")
    expect(from).toHaveBeenCalledWith("reports")
    expect(createSignedUrl).toHaveBeenCalledWith("a/b.pdf", 60, undefined)
  })

  it("asks for an attachment under the file's name", async () => {
    createSignedUrl.mockResolvedValue({
      data: { signedUrl: "https://s/2" },
      error: null,
    })

    await createSignedReadUrl("a/b.docx", "report.docx")
    expect(createSignedUrl).toHaveBeenCalledWith("a/b.docx", 60, {
      download: "report.docx",
    })
  })

  it("is null when Storage refuses", async () => {
    createSignedUrl.mockResolvedValue({ data: null, error: { message: "no" } })
    expect(await createSignedReadUrl("a/b.pdf")).toBeNull()
  })
})
