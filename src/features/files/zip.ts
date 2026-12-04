import "server-only"

import { inflateRawSync } from "node:zlib"

// A small ZIP reader for the DOCX check (AD-10): the central directory, then
// single entries inflated under a size cap. It reads, never extracts, and
// refuses anything it can't bound: encryption, ZIP64, an unknown compression
// method, too many entries or an entry that inflates past its cap.

const EOCD_SIGNATURE = 0x06054b50
const CENTRAL_SIGNATURE = 0x02014b50
const LOCAL_SIGNATURE = 0x04034b50
const EOCD_MIN = 22
const MAX_COMMENT = 0xffff

/** Entries in a DOCX are in the tens to low hundreds. */
export const MAX_ZIP_ENTRIES = 2000

export type ZipFailure = "malformed" | "unsupported"

/** Thrown for a file that isn't a readable ZIP (`malformed`) or that uses
 *  something this reader refuses (`unsupported`: encryption, ZIP64, an
 *  unknown method, too many entries, an entry too big to inflate). */
export class ZipError extends Error {
  constructor(readonly kind: ZipFailure) {
    super(`zip: ${kind}`)
  }
}

export type ZipEntry = {
  name: string
  method: number
  compressedSize: number
  size: number
  headerOffset: number
}

export type ZipArchive = {
  entries: ZipEntry[]
  /** The entry's bytes, inflated; throws `unsupported` past `maxBytes`. */
  read: (entry: ZipEntry, maxBytes: number) => Buffer
}

function findEndOfCentralDirectory(bytes: Buffer): number {
  const lowest = Math.max(0, bytes.length - EOCD_MIN - MAX_COMMENT)
  for (let at = bytes.length - EOCD_MIN; at >= lowest; at--) {
    if (bytes.readUInt32LE(at) === EOCD_SIGNATURE) return at
  }
  throw new ZipError("malformed")
}

export function openZip(input: Uint8Array): ZipArchive {
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength)
  if (bytes.length < EOCD_MIN) throw new ZipError("malformed")

  const eocd = findEndOfCentralDirectory(bytes)
  const count = bytes.readUInt16LE(eocd + 10)
  const directorySize = bytes.readUInt32LE(eocd + 12)
  const directoryOffset = bytes.readUInt32LE(eocd + 16)
  if (
    count === 0xffff ||
    directorySize === 0xffffffff ||
    directoryOffset === 0xffffffff
  ) {
    throw new ZipError("unsupported")
  }
  if (count > MAX_ZIP_ENTRIES) throw new ZipError("unsupported")
  if (directoryOffset + directorySize > eocd) throw new ZipError("malformed")

  const entries: ZipEntry[] = []
  let at = directoryOffset
  for (let index = 0; index < count; index++) {
    if (
      at + 46 > bytes.length ||
      bytes.readUInt32LE(at) !== CENTRAL_SIGNATURE
    ) {
      throw new ZipError("malformed")
    }
    const flags = bytes.readUInt16LE(at + 8)
    const method = bytes.readUInt16LE(at + 10)
    const compressedSize = bytes.readUInt32LE(at + 20)
    const size = bytes.readUInt32LE(at + 24)
    const nameLength = bytes.readUInt16LE(at + 28)
    const extraLength = bytes.readUInt16LE(at + 30)
    const commentLength = bytes.readUInt16LE(at + 32)
    const headerOffset = bytes.readUInt32LE(at + 42)
    const next = at + 46 + nameLength + extraLength + commentLength
    if (next > bytes.length) throw new ZipError("malformed")
    // Encrypted (bit 0), or the strong-encryption bit (6).
    if ((flags & 0x1) !== 0 || (flags & 0x40) !== 0) {
      throw new ZipError("unsupported")
    }
    if (
      compressedSize === 0xffffffff ||
      size === 0xffffffff ||
      headerOffset === 0xffffffff
    ) {
      throw new ZipError("unsupported")
    }
    entries.push({
      name: bytes.toString("utf8", at + 46, at + 46 + nameLength),
      method,
      compressedSize,
      size,
      headerOffset,
    })
    at = next
  }

  function read(entry: ZipEntry, maxBytes: number): Buffer {
    if (entry.method !== 0 && entry.method !== 8) {
      throw new ZipError("unsupported")
    }
    // Both the claimed and the stored length are bounded: a stored entry
    // is copied as is, and a header can claim any size.
    if (entry.size > maxBytes || entry.compressedSize > maxBytes) {
      throw new ZipError("unsupported")
    }
    const local = entry.headerOffset
    if (
      local + 30 > bytes.length ||
      bytes.readUInt32LE(local) !== LOCAL_SIGNATURE
    ) {
      throw new ZipError("malformed")
    }
    const start =
      local +
      30 +
      bytes.readUInt16LE(local + 26) +
      bytes.readUInt16LE(local + 28)
    const end = start + entry.compressedSize
    if (end > bytes.length) throw new ZipError("malformed")
    const raw = bytes.subarray(start, end)
    if (entry.method === 0) {
      if (raw.length > maxBytes) throw new ZipError("unsupported")
      return Buffer.from(raw)
    }
    try {
      return inflateRawSync(raw, { maxOutputLength: maxBytes })
    } catch (error) {
      const code = (error as { code?: string } | null)?.code
      throw new ZipError(
        code === "ERR_BUFFER_TOO_LARGE" ? "unsupported" : "malformed"
      )
    }
  }

  return { entries, read }
}
