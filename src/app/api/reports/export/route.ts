import { isAuthRetryableFetchError } from "@supabase/supabase-js"
import { cookies } from "next/headers"
import { after } from "next/server"

import {
  exportRequestSchema,
  exportStream,
  prepareExport,
} from "@/features/reports"
import { clientEnv } from "@/lib/env.client"
import { exportMaxBytes } from "@/lib/env.server"
import { recordErrorEvent } from "@/lib/record-error-event"
import { checkIdle, endIdleSession } from "@/lib/supabase/idle"
import { createClient } from "@/lib/supabase/server"

// 150 MB takes a while on a slow connection (Hobby allows 300 s, streaming
// included). `request.signal` fires on a client disconnect only because
// vercel.json opts this path in with `supportsCancellation`; without it a
// closed tab wouldn't stop the export and an undelivered ZIP would be recorded.
export const maxDuration = 300

// A token refreshed mid-stream can't reach the browser (the headers are
// gone), and each file's client would refresh again with the spent refresh
// token, which signs the admin out. So the token must outlive the stream,
// plus the 90 s before expiry at which supabase-js refreshes.
const TOKEN_MIN_SECONDS = maxDuration + 100

const NO_STORE = { "Cache-Control": "private, no-store" }
const BODY_MAX_BYTES = 64 * 1024

function refuse(status: number, code?: string, bytes?: number) {
  return Response.json(code === undefined ? {} : { code, bytes }, {
    status,
    headers: NO_STORE,
  })
}

// The batch ZIP export (Story 6.6, PRD 3.4). One POST streams one ZIP and
// records what it held. /api isn't proxied, so the Origin and the session
// are checked here; the caller's own session reads and records, never the
// secret key, and Postgres decides who may export.
//
// - foreign or missing Origin: 403
// - signed out or idle: 401
// - a malformed, empty or repeating body: 400, `reports.invalid_export`
// - over 100 files or `EXPORT_MAX_BYTES`: 422 `reports.export_too_many` /
//   `reports.export_too_large` (with `bytes`), before any Storage read
// - an id the caller can't read (staff included), or one that is gone: 404
//   `reports.not_found`
// - otherwise 200 with the ZIP, streamed. A fault after that point errors the
//   stream and is recorded after the response.
export async function POST(request: Request) {
  if (
    request.headers.get("origin") !==
    new URL(clientEnv.NEXT_PUBLIC_SITE_URL).origin
  ) {
    return refuse(403)
  }

  try {
    const supabase = await createClient()
    const { data, error: claimsError } = await supabase.auth.getClaims()
    if (claimsError && isAuthRetryableFetchError(claimsError)) {
      throw claimsError
    }
    if (claimsError || !data?.claims?.sub) return refuse(401)

    const cookieStore = await cookies()
    const idle = await checkIdle(supabase)
    if (idle.kind === "expired") {
      await endIdleSession(supabase, cookieStore)
      return refuse(401)
    }

    if (data.claims.exp - Date.now() / 1000 < TOKEN_MIN_SECONDS) {
      const { error } = await supabase.auth.refreshSession()
      if (error && isAuthRetryableFetchError(error)) throw error
      if (error) return refuse(401)
    }

    const text = await request.text()
    let ids: string[] | null = null
    if (text.length <= BODY_MAX_BYTES) {
      try {
        const parsed = exportRequestSchema.safeParse(JSON.parse(text))
        if (parsed.success) ids = parsed.data.ids
      } catch {
        // Not JSON: ids stays null.
      }
    }
    if (ids === null) return refuse(400, "reports.invalid_export")

    const prepared = await prepareExport(ids, exportMaxBytes)
    if (!prepared.ok) {
      const { status, code } = prepared.refusal
      return refuse(
        status,
        code,
        "bytes" in prepared.refusal ? prepared.refusal.bytes : undefined
      )
    }

    const { stream, outcome } = exportStream(prepared.plan, request.signal)
    after(async () => {
      const result = await outcome
      if (result.kind !== "fault") return
      console.error("POST /api/reports/export failed", result.error)
      await recordErrorEvent(result.error, {
        route: "route /api/reports/export",
      })
    })
    return new Response(stream, {
      status: 200,
      headers: {
        ...NO_STORE,
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${prepared.plan.zipName}"`,
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (error) {
    console.error("POST /api/reports/export failed", error)
    after(() => recordErrorEvent(error, { route: "route /api/reports/export" }))
    return refuse(500)
  }
}
