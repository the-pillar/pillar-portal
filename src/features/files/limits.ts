// What an upload may be. No imports: client-safe, and the uploader, the
// schemas and the validator all read it.

/** The `reports` bucket's file size limit (AD-10). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

export const PDF_TYPE = "application/pdf"
export const DOCX_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

export const DOCUMENT_TYPES = [PDF_TYPE, DOCX_TYPE] as const
export type DocumentType = (typeof DOCUMENT_TYPES)[number]

/** The extensions a pick may have, and the type each is declared as. */
export const EXTENSION_TYPES: Readonly<Record<string, DocumentType>> = {
  pdf: PDF_TYPE,
  docx: DOCX_TYPE,
}

/** The extension of a file name, lowercase, without the dot ("" if none). */
export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".")
  return dot < 0 ? "" : fileName.slice(dot + 1).toLowerCase()
}
