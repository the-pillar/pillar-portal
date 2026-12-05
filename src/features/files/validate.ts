import "server-only"

import {
  DOCX_TYPE,
  type DocumentType,
  MAX_UPLOAD_BYTES,
  PDF_TYPE,
} from "./limits"
import { openZip, ZipError, type ZipArchive } from "./zip"

// Content validation (AD-10): the bytes decide what a file is, never its name
// or the type the browser declared.

export type ValidationResult =
  | { ok: true; mime: DocumentType }
  | { ok: false; code: "files.not_document" | "files.unsafe_docx" }

const NOT_DOCUMENT = { ok: false, code: "files.not_document" } as const
const UNSAFE_DOCX = { ok: false, code: "files.unsafe_docx" } as const

const MAIN_DOCUMENT_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"
// The Content_Types and .rels parts are small; the cap bounds what a hostile
// archive can make the server inflate.
const MAX_PART_BYTES = 1024 * 1024
const MAX_RELS_TOTAL_BYTES = 4 * 1024 * 1024
// The only external relationship allowed: a Word hyperlink (Transitional and
// Strict type URIs).
const HYPERLINK_TYPES = new Set([
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink",
  "http://purl.oclc.org/ooxml/officeDocument/relationships/hyperlink",
])
// Any namespace prefix: `<r:Relationship …>` is the same element to a parser.
const RELATIONSHIP_ELEMENT =
  /<(?:[^\s<>:/"'=]+:)?Relationship\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi
const ATTRIBUTE = /([^\s=/<>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
}

// XML character references and the five named entities, so an encoded value
// compares as its decoded text.
function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, body) => {
    const named = NAMED_ENTITIES[body]
    if (named) return named
    if (body[0] !== "#") return match
    const code =
      body[1] === "x" || body[1] === "X"
        ? parseInt(body.slice(2), 16)
        : parseInt(body.slice(1), 10)
    return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
      ? String.fromCodePoint(code)
      : match
  })
}

// Whether a .rels part holds an external relationship that isn't a hyperlink.
function hasUnsafeExternal(xml: string): boolean {
  for (const element of xml.matchAll(RELATIONSHIP_ELEMENT)) {
    const attributes = new Map<string, string>()
    for (const attribute of element[1].matchAll(ATTRIBUTE)) {
      attributes.set(
        attribute[1].toLowerCase(),
        decodeEntities(attribute[2] ?? attribute[3] ?? "")
      )
    }
    const mode = attributes.get("targetmode")?.trim().toLowerCase()
    if (
      mode === "external" &&
      !HYPERLINK_TYPES.has(attributes.get("type") ?? "")
    ) {
      return true
    }
  }
  return false
}

function startsWith(bytes: Uint8Array, ascii: string): boolean {
  if (bytes.length < ascii.length) return false
  for (let i = 0; i < ascii.length; i++) {
    if (bytes[i] !== ascii.charCodeAt(i)) return false
  }
  return true
}

// `%PDF-` at offset 0 and `%%EOF` in the last 1 KB.
function isPdf(bytes: Uint8Array): boolean {
  if (!startsWith(bytes, "%PDF-")) return false
  const tail = Buffer.from(
    bytes.buffer,
    bytes.byteOffset + Math.max(0, bytes.length - 1024),
    Math.min(1024, bytes.length)
  )
  return tail.includes("%%EOF")
}

function isZip(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  )
}

function validateDocx(bytes: Uint8Array): ValidationResult {
  let zip: ZipArchive
  try {
    zip = openZip(bytes)
  } catch (error) {
    if (error instanceof ZipError && error.kind === "unsupported") {
      return UNSAFE_DOCX
    }
    return NOT_DOCUMENT
  }

  try {
    const names = new Map(
      zip.entries.map((entry) => [entry.name.toLowerCase(), entry])
    )
    // Macros: a VBA project anywhere in the package.
    if (zip.entries.some((e) => /(^|\/)vbaproject\.bin$/i.test(e.name))) {
      return UNSAFE_DOCX
    }

    const types = names.get("[content_types].xml")
    if (!types || !names.has("word/document.xml")) return NOT_DOCUMENT
    const typesXml = zip.read(types, MAX_PART_BYTES).toString("utf8")
    if (!typesXml.includes(MAIN_DOCUMENT_TYPE)) return NOT_DOCUMENT

    // External relationships other than hyperlinks: a linked template, a
    // remote image or object. The total counts the bytes actually inflated,
    // never the sizes an archive claims.
    let relsBytes = 0
    for (const entry of zip.entries) {
      if (!entry.name.toLowerCase().endsWith(".rels")) continue
      const part = zip.read(
        entry,
        Math.min(MAX_PART_BYTES, MAX_RELS_TOTAL_BYTES - relsBytes)
      )
      relsBytes += part.length
      if (hasUnsafeExternal(part.toString("utf8"))) return UNSAFE_DOCX
    }
  } catch (error) {
    if (error instanceof ZipError && error.kind === "unsupported") {
      return UNSAFE_DOCX
    }
    return NOT_DOCUMENT
  }

  return { ok: true, mime: DOCX_TYPE }
}

/**
 * Checks the bytes of an uploaded file against the type the member declared.
 * A PDF needs `%PDF-` at the start and `%%EOF` near the end; a DOCX is a ZIP
 * with a main document part, no VBA project and no external relationship. A
 * file whose content is the other type counts as spoofed, so does anything
 * else, and one over the bucket's size limit.
 */
export function validateDocument(
  bytes: Uint8Array,
  declaredType: string
): ValidationResult {
  if (bytes.length === 0 || bytes.length > MAX_UPLOAD_BYTES) return NOT_DOCUMENT

  if (declaredType === PDF_TYPE) {
    return isPdf(bytes) ? { ok: true, mime: PDF_TYPE } : NOT_DOCUMENT
  }
  if (declaredType === DOCX_TYPE) {
    return isZip(bytes) ? validateDocx(bytes) : NOT_DOCUMENT
  }
  return NOT_DOCUMENT
}
