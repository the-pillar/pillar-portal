import { AsyncLocalStorage } from "node:async_hooks"

import { beforeEach, describe, expect, it, vi } from "vitest"

const { createClient, rpc } = vi.hoisted(() => {
  const rpc = vi.fn()
  return { createClient: vi.fn(async () => ({ rpc })), rpc }
})

vi.mock("@/lib/supabase/server", () => ({ createClient }))
vi.mock("@/features/files", () => ({ readStoredFile: vi.fn() }))

import {
  exportStream,
  prepareExport,
  type ExportDeps,
  type ExportPlan,
} from "./export-zip"

const MB = 1024 * 1024
const id = (n: number) =>
  `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`

const row = (n: number, over: Record<string, unknown> = {}) => ({
  report_id: id(n),
  file_version: 1,
  file_path: `t/m/${n}.pdf`,
  file_mime: "application/pdf",
  file_size: 1000,
  member_name: "Juan dela Cruz",
  desk_name: "Layout",
  academic_year: "2026-2027",
  semester: "1st_sem",
  ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
})

describe("prepareExport", () => {
  it("builds the plan: names, versions, the ZIP's name and the total", async () => {
    rpc.mockResolvedValue({
      data: [row(2, { file_version: 3, desk_name: null }), row(1)],
      error: null,
    })
    const result = await prepareExport([id(1), id(2)], 150 * MB)
    expect(rpc).toHaveBeenCalledWith("report_export_files", {
      ids: [id(1), id(2)],
    })
    expect(result).toEqual({
      ok: true,
      plan: {
        zipName: "ThePillar_Reports_1stSem_2026-2027.zip",
        totalBytes: 2000,
        entries: [
          {
            reportId: id(1),
            version: 1,
            path: "t/m/1.pdf",
            size: 1000,
            name: "Layout/dela_Cruz_Juan_00000001.pdf",
          },
          {
            reportId: id(2),
            version: 3,
            path: "t/m/2.pdf",
            size: 1000,
            name: "Editorial_Board/dela_Cruz_Juan_00000002.pdf",
          },
        ],
      },
    })
  })

  it("refuses over 100 ids before reading anything", async () => {
    const ids = Array.from({ length: 101 }, (_, i) => id(i + 1))
    expect(await prepareExport(ids, 150 * MB)).toEqual({
      ok: false,
      refusal: { status: 422, code: "reports.export_too_many" },
    })
    expect(createClient).not.toHaveBeenCalled()
  })

  it("refuses over the byte cap, naming the bytes", async () => {
    rpc.mockResolvedValue({
      data: [row(1, { file_size: 2 * MB }), row(2, { file_size: 2 * MB })],
      error: null,
    })
    expect(await prepareExport([id(1), id(2)], 3 * MB)).toEqual({
      ok: false,
      refusal: { status: 422, code: "reports.export_too_large", bytes: 4 * MB },
    })
  })

  it("refuses when an id comes back missing (staff get nothing)", async () => {
    rpc.mockResolvedValue({ data: [row(1)], error: null })
    expect(await prepareExport([id(1), id(2)], 150 * MB)).toEqual({
      ok: false,
      refusal: { status: 404, code: "reports.not_found" },
    })
    rpc.mockResolvedValue({ data: [], error: null })
    expect((await prepareExport([id(1)], 150 * MB)).ok).toBe(false)
  })

  it("refuses two semesters", async () => {
    rpc.mockResolvedValue({
      data: [row(1), row(2, { semester: "2nd_sem" })],
      error: null,
    })
    expect(await prepareExport([id(1), id(2)], 150 * MB)).toEqual({
      ok: false,
      refusal: { status: 400, code: "reports.invalid_export" },
    })
  })

  it("throws on a failed read", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } })
    await expect(prepareExport([id(1)], 150 * MB)).rejects.toThrow(/boom/)
  })
})

// A stored-ZIP reader: the end record, the central directory, then each
// entry's local header and bytes. Throws on anything but a whole ZIP.
function readZip(zip: Uint8Array) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const end = zip.length - 22
  expect(view.getUint32(end, true)).toBe(0x06054b50)
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const entries: {
    name: string
    bytes: Uint8Array
    flags: number
    method: number
  }[] = []
  for (let i = 0; i < count; i += 1) {
    expect(view.getUint32(at, true)).toBe(0x02014b50)
    const flags = view.getUint16(at + 8, true)
    const method = view.getUint16(at + 10, true)
    const size = view.getUint32(at + 20, true)
    const nameLength = view.getUint16(at + 28, true)
    const extraLength = view.getUint16(at + 30, true)
    const commentLength = view.getUint16(at + 32, true)
    const local = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(
      zip.subarray(at + 46, at + 46 + nameLength)
    )
    expect(view.getUint32(local, true)).toBe(0x04034b50)
    const start =
      local +
      30 +
      view.getUint16(local + 26, true) +
      view.getUint16(local + 28, true)
    entries.push({ name, bytes: zip.slice(start, start + size), flags, method })
    at += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

async function drain(stream: ReadableStream<Uint8Array>) {
  const chunks: Uint8Array[] = []
  const reader = stream.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
    }
    return { chunks, error: null as unknown }
  } catch (error) {
    return { chunks, error }
  }
}

const join = (chunks: Uint8Array[]) => {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.length
  }
  return out
}

const plan = (count: number): ExportPlan => ({
  zipName: "x.zip",
  totalBytes: count * 1000,
  entries: Array.from({ length: count }, (_, i) => ({
    reportId: id(i + 1),
    version: i + 1,
    path: `p/${i + 1}`,
    size: 1000 + i,
    name: `Layout/Name_${i + 1}.pdf`,
  })),
})

const bytesOf = (path: string, size: number) => {
  const buffer = Buffer.alloc(size, path.length)
  buffer.write(path)
  return buffer
}

function deps(over: Partial<ExportDeps> = {}) {
  const readFile = vi.fn(async (path: string) => {
    const n = Number(path.split("/")[1])
    return bytesOf(path, 1000 + n - 1)
  })
  const record = vi.fn(async () => {})
  return { readFile, record, ...over } as ExportDeps & {
    readFile: ReturnType<typeof vi.fn>
    record: ReturnType<typeof vi.fn>
  }
}

describe("exportStream", () => {
  it("streams a whole stored ZIP, entry by entry, then records every version", async () => {
    const d = deps()
    const { stream, outcome } = exportStream(
      plan(3),
      new AbortController().signal,
      d
    )
    const { chunks, error } = await drain(stream)
    expect(error).toBeNull()
    expect(await outcome).toEqual({ kind: "done" })

    const entries = readZip(join(chunks))
    expect(entries.map((e) => e.name)).toEqual([
      "Layout/Name_1.pdf",
      "Layout/Name_2.pdf",
      "Layout/Name_3.pdf",
    ])
    entries.forEach((entry, i) => {
      expect(entry.bytes).toEqual(
        new Uint8Array(bytesOf(`p/${i + 1}`, 1000 + i))
      )
      expect(entry.method).toBe(0)
      // Bit 3 is the data descriptor some unzip tools reject.
      expect(entry.flags & 0x08).toBe(0)
    })
    expect(d.record).toHaveBeenCalledTimes(1)
    expect(d.record).toHaveBeenCalledWith([id(1), id(2), id(3)], [1, 2, 3])
  })

  it("doesn't read ahead of the consumer: large files are read one at a time", async () => {
    const big = plan(12)
    big.entries.forEach((entry) => (entry.size = 2 * MB))
    const d = deps()
    d.readFile.mockImplementation(async () => Buffer.alloc(2 * MB, 7))
    const { stream } = exportStream(big, new AbortController().signal, d)
    const reader = stream.getReader()
    await reader.read()
    await new Promise((resolve) => setTimeout(resolve, 50))
    // Nobody is reading, so the archive stalls on the first files.
    expect(d.readFile.mock.calls.length).toBeLessThanOrEqual(3)
    await reader.cancel()
  })

  it("withholds the last bytes until the recording succeeds, and errors when it fails", async () => {
    const d = deps({
      record: vi.fn(async () => {
        throw new Error("record failed")
      }),
    })
    const { stream, outcome } = exportStream(
      plan(2),
      new AbortController().signal,
      d
    )
    const { chunks, error } = await drain(stream)
    expect(error).toEqual(new Error("record failed"))
    expect(await outcome).toMatchObject({ kind: "fault" })
    const body = join(chunks)
    // Whatever arrived is not a whole ZIP: its end record never came.
    expect(
      body.length >= 22 &&
        new DataView(body.buffer, body.byteOffset, body.length).getUint32(
          body.length - 22,
          true
        ) === 0x06054b50
    ).toBe(false)
  })

  it("errors, records nothing and reports a fault when Storage fails mid-stream", async () => {
    const d = deps()
    d.readFile.mockImplementation(async (path: string) =>
      path === "p/2"
        ? null
        : bytesOf(path, 1000 + Number(path.split("/")[1]) - 1)
    )
    const { stream, outcome } = exportStream(
      plan(3),
      new AbortController().signal,
      d
    )
    const { error } = await drain(stream)
    expect(error).toBeInstanceOf(Error)
    expect(await outcome).toMatchObject({ kind: "fault" })
    expect(d.record).not.toHaveBeenCalled()
    expect(d.readFile).toHaveBeenCalledTimes(2)
  })

  it("errors when a file's size isn't its row's", async () => {
    const d = deps()
    d.readFile.mockResolvedValue(Buffer.alloc(5))
    const { stream, outcome } = exportStream(
      plan(1),
      new AbortController().signal,
      d
    )
    const { error } = await drain(stream)
    expect(error).toBeInstanceOf(Error)
    expect(await outcome).toMatchObject({ kind: "fault" })
    expect(d.record).not.toHaveBeenCalled()
  })

  it("stops reading, records nothing and reports no fault when the admin leaves", async () => {
    const abort = new AbortController()
    const d = deps()
    const { stream, outcome } = exportStream(plan(5), abort.signal, d)
    const reader = stream.getReader()
    await reader.read()
    abort.abort()
    await reader.cancel().catch(() => {})
    expect(await outcome).toEqual({ kind: "aborted" })
    const reads = d.readFile.mock.calls.length
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(d.readFile.mock.calls.length).toBe(reads)
    expect(reads).toBeLessThan(5)
    expect(d.record).not.toHaveBeenCalled()
  })

  it("settles as aborted on the request's signal alone, with no cancel or pull", async () => {
    const abort = new AbortController()
    const d = deps()
    const { outcome } = exportStream(plan(5), abort.signal, d)
    abort.abort()
    expect(await outcome).toEqual({ kind: "aborted" })
    expect(d.record).not.toHaveBeenCalled()
  })

  // Next pulls the response from outside the request scope, where cookies()
  // throws: reading and recording must still run inside it.
  it("reads and records in the caller's async context, wherever the stream is pulled", async () => {
    const request = new AsyncLocalStorage<string>()
    const seen: (string | undefined)[] = []
    const base = deps()
    const { stream, outcome } = request.run("request", () =>
      exportStream(plan(3), new AbortController().signal, {
        readFile: async (path, signal) => {
          seen.push(request.getStore())
          return base.readFile(path, signal)
        },
        record: async () => {
          seen.push(request.getStore())
        },
      })
    )
    const { error } = await drain(stream)
    expect(error).toBeNull()
    expect(await outcome).toEqual({ kind: "done" })
    expect(seen).toEqual(["request", "request", "request", "request"])
  })

  it("treats a cancelled stream as the admin leaving", async () => {
    const d = deps()
    const { stream, outcome } = exportStream(
      plan(5),
      new AbortController().signal,
      d
    )
    await stream.cancel()
    expect(await outcome).toEqual({ kind: "aborted" })
    expect(d.record).not.toHaveBeenCalled()
  })
})
