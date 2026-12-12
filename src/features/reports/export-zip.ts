import "server-only"

import { AsyncLocalStorage } from "node:async_hooks"
import { once } from "node:events"

import { ZipArchive } from "archiver"

import { readStoredFile } from "@/features/files"
import { createClient } from "@/lib/supabase/server"

import {
  entryNames,
  exportCapCode,
  EXPORT_MAX_FILES,
  zipName,
  type ExportCapCode,
} from "./export-names"
import type { Semester } from "./terms"

// The batch ZIP export's server half (Story 6.6): load and check the
// selection, then stream one archive and record what it held.

export type ExportEntry = {
  reportId: string
  /** The file version read, which is the version recorded (AD-16). */
  version: number
  path: string
  size: number
  /** The entry's path inside the ZIP. */
  name: string
}

export type ExportPlan = {
  entries: ExportEntry[]
  zipName: string
  totalBytes: number
}

export type ExportRefusal =
  | { status: 422; code: ExportCapCode; bytes?: number }
  | { status: 404; code: "reports.not_found" }
  | { status: 400; code: "reports.invalid_export" }

export type Prepared =
  { ok: true; plan: ExportPlan } | { ok: false; refusal: ExportRefusal }

/**
 * Reads the selected reports under the caller's session (`report_export_files`
 * answers nothing to anyone but an active admin) and checks them before a
 * byte is read from Storage: at most 100 files and `maxBytes`, every id
 * readable, one semester. A failed read throws.
 */
export async function prepareExport(
  ids: readonly string[],
  maxBytes: number
): Promise<Prepared> {
  if (ids.length > EXPORT_MAX_FILES) {
    return {
      ok: false,
      refusal: { status: 422, code: "reports.export_too_many" },
    }
  }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("report_export_files", {
    ids: [...ids],
  })
  if (error) {
    throw new Error(`prepareExport: ${error.message}`, { cause: error })
  }
  const byId = new Map((data ?? []).map((row) => [row.report_id, row]))
  const rows = ids.flatMap((id) => {
    const row = byId.get(id)
    return row ? [row] : []
  })
  if (rows.length !== ids.length) {
    return { ok: false, refusal: { status: 404, code: "reports.not_found" } }
  }

  const first = rows[0]
  if (
    !first ||
    rows.some(
      (row) =>
        row.academic_year !== first.academic_year ||
        row.semester !== first.semester
    )
  ) {
    return {
      ok: false,
      refusal: { status: 400, code: "reports.invalid_export" },
    }
  }

  const totalBytes = rows.reduce((sum, row) => sum + row.file_size, 0)
  const cap = exportCapCode({ count: rows.length, bytes: totalBytes }, maxBytes)
  if (cap) {
    return {
      ok: false,
      refusal: { status: 422, code: cap, bytes: totalBytes },
    }
  }

  const names = entryNames(
    rows.map((row) => ({
      reportId: row.report_id,
      memberName: row.member_name,
      deskName: row.desk_name,
      mime: row.file_mime,
    }))
  )
  return {
    ok: true,
    plan: {
      entries: rows.map((row, index) => ({
        reportId: row.report_id,
        version: row.file_version,
        path: row.file_path,
        size: row.file_size,
        name: names[index] ?? row.report_id,
      })),
      zipName: zipName({
        academicYear: first.academic_year,
        semester: first.semester as Semester,
      }),
      totalBytes,
    },
  }
}

/** Records one export under the caller's session (`record_report_export`). */
export async function recordExport(
  reportIds: string[],
  fileVersions: number[]
): Promise<void> {
  const supabase = await createClient()
  const { error } = await supabase.rpc("record_report_export", {
    report_ids: reportIds,
    file_versions: fileVersions,
  })
  if (error) {
    throw new Error(`recordExport: ${error.message}`, { cause: error })
  }
}

export type ExportDeps = {
  readFile: (path: string, signal: AbortSignal) => Promise<Buffer | null>
  record: (reportIds: string[], fileVersions: number[]) => Promise<void>
}

const DEFAULT_DEPS: ExportDeps = {
  readFile: readStoredFile,
  record: recordExport,
}

/** How the stream ended: whole and recorded, abandoned, or a server fault. */
export type ExportOutcome =
  { kind: "done" } | { kind: "aborted" } | { kind: "fault"; error: unknown }

/**
 * The ZIP as a byte stream, and how it ended. Files are read one at a time,
 * each only once the archive has taken the one before, each URL minted as its
 * turn comes (it lives 60 seconds). A file that can't be read, or whose size
 * differs from its row, errors the stream. The archive's last chunk is held
 * back until `record` succeeds: a stream that ends early, or whose recording
 * failed, never carries the ZIP's end record. `signal` is the admin leaving:
 * reading stops, nothing is recorded and the outcome is `aborted`.
 *
 * Call it inside the request: `record` runs in the caller's async context,
 * because Next pulls the response from outside the request scope, where
 * `cookies()` (so `createClient()`) throws.
 */
export function exportStream(
  plan: ExportPlan,
  signal: AbortSignal,
  deps: ExportDeps = DEFAULT_DEPS
): { stream: ReadableStream<Uint8Array>; outcome: Promise<ExportOutcome> } {
  const inRequest = AsyncLocalStorage.snapshot()
  const stop = new AbortController()

  const archive = new ZipArchive({ store: true, zlib: { level: 0 } })
  // The producer's own failure reaches the consumer through destroy().
  archive.on("error", () => {})

  let settle: (outcome: ExportOutcome) => void = () => {}
  const outcome = new Promise<ExportOutcome>((resolve) => {
    settle = (value) => {
      signal.removeEventListener("abort", onAbort)
      resolve(value)
    }
  })

  // Settles here too: the server may never pull or cancel again, and the
  // route's `after()` waits on the outcome.
  function onAbort() {
    stop.abort()
    archive.destroy()
    settle({ kind: "aborted" })
  }
  if (signal.aborted) onAbort()
  else signal.addEventListener("abort", onAbort, { once: true })

  // The consumer is waiting on an empty archive: everything already
  // written has gone down the response, so the next file may be read. The
  // archive itself never pushes back (a write always succeeds), so without
  // this every file would sit in memory at once.
  let starved = false
  let onStarved: (() => void) | undefined
  function starve(value: boolean) {
    starved = value
    if (value) {
      onStarved?.()
      onStarved = undefined
    }
  }
  function demand(): Promise<void> {
    if (starved) return Promise.resolve()
    return new Promise((resolve) => {
      onStarved = resolve
      stop.signal.addEventListener("abort", () => resolve(), { once: true })
    })
  }

  async function produce() {
    let first = true
    for (const entry of plan.entries) {
      if (!first) await demand()
      first = false
      if (stop.signal.aborted) return
      const bytes = await deps.readFile(entry.path, stop.signal)
      if (stop.signal.aborted) return
      if (!bytes) {
        throw new Error(`export: could not read the file of ${entry.reportId}`)
      }
      if (bytes.length !== entry.size) {
        throw new Error(
          `export: ${entry.reportId} is ${bytes.length} bytes, its row says ${entry.size}`
        )
      }
      const taken = once(archive, "entry", { signal: stop.signal })
      archive.append(bytes, { name: entry.name, store: true })
      await taken
    }
    await archive.finalize()
  }

  const iterator = archive[Symbol.asyncIterator]()
  let held: Uint8Array | null = null

  // A high water mark of 0: the archive is pulled only for a reader that is
  // waiting, never into a queue.
  const stream = new ReadableStream<Uint8Array>(
    {
      start() {
        produce().catch((error: unknown) => {
          if (stop.signal.aborted) return
          archive.destroy(
            error instanceof Error ? error : new Error(String(error))
          )
        })
      },
      async pull(controller) {
        try {
          for (;;) {
            starve(archive.readableLength === 0)
            const next = await iterator.next()
            starve(false)
            if (stop.signal.aborted) {
              controller.error(new Error("export aborted"))
              settle({ kind: "aborted" })
              return
            }
            if (next.done) {
              await inRequest(() =>
                deps.record(
                  plan.entries.map((entry) => entry.reportId),
                  plan.entries.map((entry) => entry.version)
                )
              )
              if (held) controller.enqueue(held)
              controller.close()
              settle({ kind: "done" })
              return
            }
            const chunk = new Uint8Array(next.value as Buffer)
            const previous = held
            held = chunk
            if (previous) {
              controller.enqueue(previous)
              return
            }
          }
        } catch (error) {
          controller.error(error)
          stop.abort()
          archive.destroy()
          settle(
            signal.aborted ? { kind: "aborted" } : { kind: "fault", error }
          )
        }
      },
      cancel() {
        stop.abort()
        archive.destroy()
        settle({ kind: "aborted" })
      },
    },
    { highWaterMark: 0 }
  )

  return { stream, outcome }
}
