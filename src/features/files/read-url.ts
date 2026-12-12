import "server-only"

import { createClient } from "@/lib/supabase/server"

import { REPORTS_BUCKET } from "./storage"

/** How long a read URL lives (AD-10): one click's worth. */
export const READ_URL_SECONDS = 60

/**
 * A signed URL to read one stored file, minted under the caller's own session
 * so the storage SELECT policy (the owner or an admin, through the report row)
 * decides, never the path. `downloadAs` makes the response an attachment with
 * that file name. The URL is for this click only: never store, log or email
 * it. Null when Storage refuses.
 */
export async function createSignedReadUrl(
  path: string,
  downloadAs?: string
): Promise<string | null> {
  const supabase = await createClient()
  const { data, error } = await supabase.storage
    .from(REPORTS_BUCKET)
    .createSignedUrl(
      path,
      READ_URL_SECONDS,
      downloadAs ? { download: downloadAs } : undefined
    )
  if (error || !data) return null
  return data.signedUrl
}

/**
 * One stored file's bytes, read through a URL minted right now under the
 * caller's own session (so the storage policy decides, and the 60 seconds
 * start with this read, not with the caller's plan). Null when Storage
 * refuses, answers with anything but 200, or the read is cut short or
 * aborted by `signal`. Reports are 10 MB at most: the file is held whole.
 */
export async function readStoredFile(
  path: string,
  signal?: AbortSignal
): Promise<Buffer | null> {
  const url = await createSignedReadUrl(path)
  if (!url) return null
  try {
    const response = await fetch(url, { signal, cache: "no-store" })
    if (!response.ok) return null
    return Buffer.from(await response.arrayBuffer())
  } catch {
    return null
  }
}
