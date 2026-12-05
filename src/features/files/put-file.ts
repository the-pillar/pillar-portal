// The one browser upload (AD-10): a raw PUT of the file to the signed URL, the
// shape storage-js's uploadToSignedUrl sends for a non-Blob body. XHR rather
// than fetch, for upload progress. No imports: client-safe.

export type PutOutcome = "ok" | "stopped" | "failed"

/**
 * PUTs `file` to `signedUrl`. `stopped` means the connection dropped or the
 * request was aborted (nothing reached the server for certain); `failed` is
 * a response that wasn't a success.
 */
export function putFile(
  signedUrl: string,
  file: Blob,
  contentType: string,
  onProgress: (percent: number) => void
): Promise<PutOutcome> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest()
    request.open("PUT", signedUrl)
    request.setRequestHeader("x-upsert", "false")
    request.setRequestHeader("content-type", contentType)
    request.setRequestHeader("cache-control", "max-age=3600")
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.round((event.loaded / event.total) * 100))
      }
    }
    request.onload = () =>
      resolve(request.status >= 200 && request.status < 300 ? "ok" : "failed")
    request.onerror = () => resolve("stopped")
    request.onabort = () => resolve("stopped")
    request.ontimeout = () => resolve("stopped")
    request.send(file)
  })
}
