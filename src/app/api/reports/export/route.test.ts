import { beforeEach, describe, expect, it, vi } from "vitest"

const {
  after,
  cookieStore,
  createClient,
  getClaims,
  recordErrorEvent,
  refreshSession,
  rpc,
  prepareExport,
  exportStream,
} = vi.hoisted(() => ({
  after: vi.fn<(task: () => unknown) => void>(),
  cookieStore: {
    getAll: vi.fn(() => [{ name: "sb-r-auth-token" }]),
    delete: vi.fn(),
    set: vi.fn(),
  },
  createClient: vi.fn(),
  getClaims: vi.fn(),
  recordErrorEvent: vi.fn(async () => {}),
  refreshSession: vi.fn(),
  rpc: vi.fn(),
  prepareExport: vi.fn(),
  exportStream: vi.fn(),
}))

vi.mock("@/lib/supabase/server", () => ({ createClient }))
vi.mock("next/headers", () => ({ cookies: async () => cookieStore }))
vi.mock("next/server", () => ({ after }))
vi.mock("@/lib/record-error-event", () => ({ recordErrorEvent }))
vi.mock("@/lib/env.client", () => ({
  clientEnv: { NEXT_PUBLIC_SITE_URL: "https://pillar.example" },
}))
vi.mock("@/lib/env.server", () => ({ exportMaxBytes: 1000 }))
// The slice's real schema is tested in its own schemas.test.ts; this stand-in
// has the same shape, so the route's refusals can be exercised here.
vi.mock("@/features/reports", async () => {
  const { z } = await import("zod")
  const exportRequestSchema = z
    .object({ ids: z.array(z.uuid()).min(1).max(1000) })
    .strict()
    .refine((input) => new Set(input.ids).size === input.ids.length)
  return { exportRequestSchema, prepareExport, exportStream }
})

import { POST } from "./route"

const ID = "00000000-0000-4000-8000-000000000001"
const ID2 = "00000000-0000-4000-8000-000000000002"
const signedIn = (secondsLeft: number) => ({
  data: {
    claims: { sub: "u", exp: Math.floor(Date.now() / 1000) + secondsLeft },
  },
  error: null,
})
const PLAN = { zipName: "ThePillar_Reports_1stSem_2026-2027.zip", entries: [] }

function post(body: unknown, origin: string | null = "https://pillar.example") {
  return POST(
    new Request("https://pillar.example/api/reports/export", {
      method: "POST",
      headers: origin === null ? {} : { origin },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  getClaims.mockResolvedValue(signedIn(3600))
  rpc.mockResolvedValue({ data: [], error: null })
  refreshSession.mockResolvedValue({ error: null })
  createClient.mockResolvedValue({
    auth: {
      getClaims,
      refreshSession,
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
    rpc,
  })
  prepareExport.mockResolvedValue({ ok: true, plan: PLAN })
  exportStream.mockReturnValue({
    stream: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]))
        controller.close()
      },
    }),
    outcome: Promise.resolve({ kind: "done" }),
  })
})

describe("POST /api/reports/export", () => {
  it.each(["https://evil.example", null])(
    "answers 403 for the Origin %j and touches nothing",
    async (origin) => {
      const res = await post({ ids: [ID] }, origin)
      expect(res.status).toBe(403)
      expect(createClient).not.toHaveBeenCalled()
      expect(prepareExport).not.toHaveBeenCalled()
    }
  )

  it("answers 401 when signed out", async () => {
    getClaims.mockResolvedValue({ data: null, error: new Error("no session") })
    const res = await post({ ids: [ID] })
    expect(res.status).toBe(401)
    expect(prepareExport).not.toHaveBeenCalled()
  })

  it("refreshes a token that could expire mid-stream before reading anything", async () => {
    getClaims.mockResolvedValue(signedIn(380))
    const res = await post({ ids: [ID] })
    expect(res.status).toBe(200)
    expect(refreshSession.mock.invocationCallOrder[0]).toBeLessThan(
      prepareExport.mock.invocationCallOrder[0]!
    )
  })

  it("leaves a token that outlives the stream alone", async () => {
    await post({ ids: [ID] })
    expect(refreshSession).not.toHaveBeenCalled()
  })

  it("answers 401 when that refresh is refused", async () => {
    getClaims.mockResolvedValue(signedIn(380))
    refreshSession.mockResolvedValue({ error: new Error("spent") })
    const res = await post({ ids: [ID] })
    expect(res.status).toBe(401)
    expect(prepareExport).not.toHaveBeenCalled()
  })

  it("answers 401 and ends an expired shared session", async () => {
    rpc.mockResolvedValue({
      data: [{ expires_at: "2000-01-01T00:00:00+00:00", expired: true }],
      error: null,
    })
    const res = await post({ ids: [ID] })
    expect(res.status).toBe(401)
    expect(prepareExport).not.toHaveBeenCalled()
  })

  it.each([
    ["not JSON", "{nope"],
    ["no ids", {}],
    ["empty ids", { ids: [] }],
    ["a repeated id", { ids: [ID, ID] }],
    ["a non-uuid", { ids: ["abc"] }],
    ["extra keys", { ids: [ID], more: 1 }],
    [
      "a body that is too big",
      JSON.stringify({ ids: [ID], pad: "x".repeat(70_000) }),
    ],
  ])("answers 400 for %s, recording nothing", async (_label, body) => {
    const res = await post(body)
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({
      code: "reports.invalid_export",
    })
    expect(prepareExport).not.toHaveBeenCalled()
    expect(exportStream).not.toHaveBeenCalled()
  })

  it("passes a refusal through with its status, code and bytes", async () => {
    prepareExport.mockResolvedValue({
      ok: false,
      refusal: { status: 422, code: "reports.export_too_large", bytes: 2000 },
    })
    const res = await post({ ids: [ID, ID2] })
    expect(prepareExport).toHaveBeenCalledWith([ID, ID2], 1000)
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({
      code: "reports.export_too_large",
      bytes: 2000,
    })
    expect(exportStream).not.toHaveBeenCalled()
  })

  it("streams the ZIP as an attachment, uncached", async () => {
    const res = await post({ ids: [ID] })
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("application/zip")
    expect(res.headers.get("content-disposition")).toBe(
      `attachment; filename="${PLAN.zipName}"`
    )
    expect(res.headers.get("cache-control")).toBe("private, no-store")
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(
      new Uint8Array([1, 2])
    )
    expect(exportStream).toHaveBeenCalledWith(PLAN, expect.any(AbortSignal))
  })

  it("records a stream's fault after the response, and only a fault", async () => {
    const error = new Error("storage down")
    exportStream.mockReturnValue({
      stream: new ReadableStream(),
      outcome: Promise.resolve({ kind: "fault", error }),
    })
    await post({ ids: [ID] })
    expect(after).toHaveBeenCalledTimes(1)
    await after.mock.calls[0]![0]()
    expect(recordErrorEvent).toHaveBeenCalledWith(error, {
      route: "route /api/reports/export",
    })
  })

  it.each([{ kind: "done" }, { kind: "aborted" }])(
    "records no fault for a stream that ended %j",
    async (outcome) => {
      exportStream.mockReturnValue({
        stream: new ReadableStream(),
        outcome: Promise.resolve(outcome),
      })
      await post({ ids: [ID] })
      await after.mock.calls[0]![0]()
      expect(recordErrorEvent).not.toHaveBeenCalled()
    }
  )

  it("answers 500 and records a fault when loading throws", async () => {
    prepareExport.mockRejectedValue(new Error("boom"))
    const res = await post({ ids: [ID] })
    expect(res.status).toBe(500)
    await after.mock.calls[0]![0]()
    expect(recordErrorEvent).toHaveBeenCalledTimes(1)
  })
})
