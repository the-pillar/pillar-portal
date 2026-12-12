// The batch ZIP export's pure half (Story 6.6): the entry names, the ZIP's
// name, the caps and their copy. No imports from the server, so the browser
// can check a selection with the same code the route does.

import type { Semester } from "./terms"

/** Files per export (EXPERIENCE.md › ZIP export). */
export const EXPORT_MAX_FILES = 100
/** An entry's whole path, section folder included, in characters. */
export const ENTRY_NAME_MAX = 100

const MB = 1024 * 1024
const EDITORIAL_BOARD_FOLDER = "Editorial_Board"
const FALLBACK_NAME = "Member"

// Words that belong to the surname when they come before it. `de la` and
// `de los` are two words.
const PARTICLES = new Set([
  "de",
  "del",
  "dela",
  "delos",
  "san",
  "santa",
  "sta.",
])
// The stored types an upload may have (the files slice's `EXTENSION_TYPES`,
// kept here so this module stays free of that slice's server code).
const EXTENSIONS: Readonly<Record<string, string>> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
}

const PARTICLE_PAIRS = new Set(["la", "los"])
const SUFFIX = /^(?:jr|sr|ii|iii|iv)\.?$/i

/**
 * ASCII letters, digits and `_` only: accents drop to their base letter,
 * every other run of characters becomes one `_`, and the ends are trimmed.
 */
export function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
}

export type SplitName = { surname: string; given: string; suffix: string }

/**
 * A member's name as a surname, given name and suffix. The surname is the
 * last word plus any particles before it (de, del, dela, de la, delos, de
 * los, san, santa, sta.), ignoring case; the rest is the given name. A
 * trailing Jr., Sr., II, III or IV is the suffix, never the surname.
 */
export function splitName(name: string): SplitName {
  const words = name.split(/\s+/).filter(Boolean)
  let suffix = ""
  const last = words.at(-1)
  if (words.length > 1 && last !== undefined && SUFFIX.test(last)) {
    suffix = last
    words.pop()
  }
  if (words.length === 0) return { surname: "", given: "", suffix }

  let start = words.length - 1
  for (;;) {
    const before = words[start - 1]?.toLowerCase()
    const twoBefore = words[start - 2]?.toLowerCase()
    if (
      start >= 2 &&
      twoBefore === "de" &&
      before !== undefined &&
      PARTICLE_PAIRS.has(before)
    ) {
      start -= 2
    } else if (start >= 1 && before !== undefined && PARTICLES.has(before)) {
      start -= 1
    } else {
      break
    }
  }
  return {
    surname: words.slice(start).join(" "),
    given: words.slice(0, start).join(" "),
    suffix,
  }
}

/** The name part of an entry: `Surname_Given_Suffix`, or `Member`. */
export function nameStem(name: string): string {
  const { surname, given, suffix } = splitName(name)
  const stem = [surname, given, suffix].map(fold).filter(Boolean).join("_")
  return stem === "" ? FALLBACK_NAME : stem
}

/** The extension a stored type is saved under. */
export function extensionForType(mime: string): string {
  return EXTENSIONS[mime] ?? "bin"
}

/** The folder a report goes in: its snapshot section, or Editorial_Board. */
export function sectionFolder(deskName: string | null): string {
  const folded = deskName === null ? "" : fold(deskName)
  return folded === "" ? EDITORIAL_BOARD_FOLDER : folded
}

export type ExportFile = {
  reportId: string
  memberName: string
  deskName: string | null
  mime: string
}

/**
 * One entry name per file, in order: `<section>/<Surname>_<Given>_<8-char
 * report id>.<ext>`, at most 100 characters in all and never the same twice
 * (compared without regard to case, since a file manager may not tell).
 * A clash gets `_2`, `_3`, and a long name gives up its own end, never the
 * id or the extension.
 */
export function entryNames(files: readonly ExportFile[]): string[] {
  const taken = new Set<string>()
  return files.map((file) => {
    const folder = sectionFolder(file.deskName)
    const id = file.reportId.replaceAll("-", "").slice(0, 8)
    const ext = extensionForType(file.mime)
    const stem = nameStem(file.memberName)
    for (let n = 1; ; n += 1) {
      const counter = n === 1 ? "" : `_${n}`
      const tail = `_${id}${counter}.${ext}`
      const room = Math.max(1, ENTRY_NAME_MAX - folder.length - 1 - tail.length)
      const name = `${folder}/${stem.slice(0, room)}${tail}`
      const key = name.toLowerCase()
      if (!taken.has(key)) {
        taken.add(key)
        return name
      }
    }
  })
}

const SEMESTER_FILE_LABELS: Record<Semester, string> = {
  "1st_sem": "1stSem",
  "2nd_sem": "2ndSem",
}

/** "ThePillar_Reports_1stSem_2026-2027.zip". */
export function zipName(term: {
  academicYear: string
  semester: Semester
}): string {
  return `ThePillar_Reports_${SEMESTER_FILE_LABELS[term.semester]}_${term.academicYear}.zip`
}

export type ExportCapCode =
  "reports.export_too_many" | "reports.export_too_large"

export const EXPORT_TOO_MANY_COPY = "Select up to 100 files per export"
export const EXPORT_FAILED_COPY =
  "Export failed — try again, or export fewer files."

/** Megabytes with one decimal, rounded up so a size over the cap never reads as at it. */
export function megabytes(bytes: number): string {
  return `${(Math.ceil((bytes / MB) * 10) / 10).toFixed(1)}`
}

/** "That's 151.2 MB — export at most 150 MB at a time." */
export function tooLargeCopy(bytes: number, maxBytes: number): string {
  const cap = maxBytes / MB
  const capText = Number.isInteger(cap) ? String(cap) : cap.toFixed(1)
  return `That's ${megabytes(bytes)} MB — export at most ${capText} MB at a time.`
}

/** "Preparing 42 files…". */
export function preparingCopy(count: number): string {
  return `Preparing ${count} ${count === 1 ? "file" : "files"}…`
}

/**
 * Which cap a selection breaks, or null: over 100 files first, then over
 * the byte cap. The button and the route both ask.
 */
export function exportCapCode(
  selection: { count: number; bytes: number },
  maxBytes: number
): ExportCapCode | null {
  if (selection.count > EXPORT_MAX_FILES) return "reports.export_too_many"
  if (selection.bytes > maxBytes) return "reports.export_too_large"
  return null
}

/** The copy under the button for a broken cap, or null. */
export function exportCapMessage(
  selection: { count: number; bytes: number },
  maxBytes: number
): string | null {
  const code = exportCapCode(selection, maxBytes)
  if (code === "reports.export_too_many") return EXPORT_TOO_MANY_COPY
  if (code === "reports.export_too_large") {
    return tooLargeCopy(selection.bytes, maxBytes)
  }
  return null
}
