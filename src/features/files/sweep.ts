import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import type { Database } from "@/lib/supabase/database.types"

const BUCKET = "reports"
const STAGING_FOLDER = "staging"
const PAGE = 100
const MAX_PAGES = 20
const MAX_AGE_MS = 24 * 60 * 60 * 1000

/**
 * The daily job's sweep of upload leftovers (AD-10): staging objects older
 * than 24 hours (an abandoned or failed upload) are deleted through the
 * Storage API, then the intents older than 24 hours. `admin` is the cron's
 * secret-key client, passed in. Returns the counts for the step's log.
 */
export async function sweepStaging(
  admin: SupabaseClient<Database>,
  now: number = Date.now()
): Promise<{ stagingDeleted: number; intentsDeleted: number }> {
  const bucket = admin.storage.from(BUCKET)
  const stale: string[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await bucket.list(STAGING_FOLDER, {
      limit: PAGE,
      offset: page * PAGE,
      sortBy: { column: "created_at", order: "asc" },
    })
    if (error) throw error
    let sawFresh = false
    for (const object of data) {
      if (!object.id || !object.created_at) continue
      if (now - new Date(object.created_at).getTime() >= MAX_AGE_MS) {
        stale.push(`${STAGING_FOLDER}/${object.name}`)
      } else {
        sawFresh = true
      }
    }
    // Oldest first: a fresh object means every later one is fresh too.
    if (sawFresh || data.length < PAGE) break
  }

  let stagingDeleted = 0
  for (let at = 0; at < stale.length; at += PAGE) {
    const batch = stale.slice(at, at + PAGE)
    const { error } = await bucket.remove(batch)
    if (error) throw error
    stagingDeleted += batch.length
  }

  const { data, error } = await admin.rpc("sweep_upload_intents")
  if (error) throw error
  if (typeof data !== "number") throw new Error("files: expected a count")
  return { stagingDeleted, intentsDeleted: data }
}
