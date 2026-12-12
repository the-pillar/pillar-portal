// The review checklist's five items (EXPERIENCE.md › Review checklist), in
// the reviewer's words and in the member's, and the note's "Missing:" line.
// Pure and client-safe: ReportSlot (member) and the review drawer (admin)
// both import it.

export const CHECKLIST_ITEMS = [
  {
    id: "name",
    reviewer: "Name",
    member: "Name",
    missing: "name",
  },
  {
    id: "position",
    reviewer: "Position",
    member: "Position",
    missing: "position",
  },
  {
    id: "signature",
    reviewer: 'Signature (the member\'s own, under "Prepared by")',
    member: 'Signature (your own, under "Prepared by")',
    missing: "signature",
  },
  {
    id: "tasks",
    reviewer: "At least 3 tasks each month",
    member: "At least 3 tasks each month",
    missing: "at least 3 tasks each month",
  },
  {
    id: "proof",
    reviewer: "Proof for each output (a link or a screenshot)",
    member: "Proof for each output (a link or a screenshot)",
    missing: "proof for each output",
  },
] as const

export type ChecklistId = (typeof CHECKLIST_ITEMS)[number]["id"]

/** The member's wording, for the uploader's "Before you upload" list. */
export const MEMBER_CHECKLIST: readonly string[] = CHECKLIST_ITEMS.map(
  (item) => item.member
)

const PREFIX = "Missing: "

/**
 * The note's first line for the items still unticked: "Missing: signature,
 * proof for each output", or "" when every item is ticked.
 */
export function missingLine(ticked: ReadonlySet<ChecklistId>): string {
  const missing = CHECKLIST_ITEMS.filter((item) => !ticked.has(item.id)).map(
    (item) => item.missing
  )
  return missing.length === 0 ? "" : `${PREFIX}${missing.join(", ")}`
}

/**
 * The note after the ticks changed the "Missing" line from `previousLine` to
 * `nextLine`. A note that starts with the previous line has it swapped for
 * the new one and keeps whatever follows (the reviewer's additions); an
 * empty note takes the new line; any other note is the reviewer's own text
 * and stays as it is.
 */
export function nextNote(
  note: string,
  previousLine: string,
  nextLine: string
): string {
  if (note === "") return nextLine
  if (previousLine === "" || !note.startsWith(previousLine)) return note
  const rest = note.slice(previousLine.length)
  if (nextLine !== "") return nextLine + rest
  return rest.replace(/^(?:\r?\n|[ \t]+)/, "")
}
