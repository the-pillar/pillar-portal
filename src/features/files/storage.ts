import "server-only"

import { createAdminClient } from "@/lib/supabase/admin"

// The only module of the files slice that holds the secret-key client (AD-6):
// it signs upload URLs, reads and deletes staging objects, and writes the
// validated bytes. Nothing here reads on a member's behalf; callers decide
// who may ask (a Server Action under the member's session).

export const REPORTS_BUCKET = "reports"

export function stagingPath(uploadId: string): string {
  return `staging/${uploadId}`
}

/** A one-time signed URL to PUT the file to `staging/<upload_id>`; `upsert:
 *  false` makes a second PUT to it fail. Null when Storage refuses. */
export async function createStagingUpload(
  uploadId: string
): Promise<{ signedUrl: string } | null> {
  const { data, error } = await createAdminClient()
    .storage.from(REPORTS_BUCKET)
    .createSignedUploadUrl(stagingPath(uploadId), { upsert: false })
  if (error || !data) return null
  return { signedUrl: data.signedUrl }
}

/** The staging object's size from Storage's own record, or null if there is
 *  no object. */
export async function stagedSize(uploadId: string): Promise<number | null> {
  const { data, error } = await createAdminClient()
    .storage.from(REPORTS_BUCKET)
    .info(stagingPath(uploadId))
  if (error || !data || typeof data.size !== "number") return null
  return data.size
}

/** The staging object's bytes, or null. Callers check the size first. */
export async function downloadStaged(uploadId: string): Promise<Buffer | null> {
  const { data, error } = await createAdminClient()
    .storage.from(REPORTS_BUCKET)
    .download(stagingPath(uploadId))
  if (error || !data) return null
  return Buffer.from(await data.arrayBuffer())
}

/** Writes the validated bytes at `path` with the validated type; refuses to
 *  overwrite. Returns whether it stored them. */
export async function storeValidated(
  path: string,
  bytes: Buffer,
  contentType: string
): Promise<boolean> {
  const { error } = await createAdminClient()
    .storage.from(REPORTS_BUCKET)
    .upload(path, bytes, { contentType, upsert: false })
  return !error
}

/** Deletes objects through the Storage API (a direct DELETE on
 *  storage.objects is refused). A missing object is not an error. */
export async function removeObjects(paths: string[]): Promise<boolean> {
  if (paths.length === 0) return true
  const { error } = await createAdminClient()
    .storage.from(REPORTS_BUCKET)
    .remove(paths)
  return !error
}

/** The server's word that the staging bytes were read and are what the member
 *  declared (`mark_upload_validated`, service_role only). Returns the
 *  promoted path, or the command's error. */
export async function markValidated(
  uploadId: string,
  mime: string,
  size: number
): Promise<{ path: string } | { error: { message: string } }> {
  const { data, error } = await createAdminClient().rpc(
    "mark_upload_validated",
    { upload_id: uploadId, file_mime: mime, file_size: size }
  )
  if (error) return { error }
  return { path: data }
}
