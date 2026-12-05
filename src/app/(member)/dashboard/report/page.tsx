import type { Metadata } from "next"

import { FileUploader } from "@/features/files"
import { requireActiveMember } from "@/features/members"
import {
  canCreateReport,
  finalizeReportUploadAction,
  getCurrentTerm,
  getMyReport,
  termLabel,
} from "@/features/reports"
import { formatInPht } from "@/lib/time"

export const metadata: Metadata = {
  title: "My report",
}

// The review checklist's five items, in its words (EXPERIENCE.md › Report
// uploader).
const CHECKLIST = [
  "Name",
  "Position",
  'Signature (your own, under "Prepared by")',
  "At least 3 tasks each month",
  "Proof for each output (a link or a screenshot)",
]

function dayAndTime(instant: string): string {
  return `${formatInPht(instant, "MMM d")}, ${formatInPht(instant, "h:mm a")}`
}

// What the member sees when the uploader is hidden: display only, the
// database decides whether an upload is accepted (can_create_report).
function windowLine(
  opensAt: string | null,
  closesAt: string | null,
  now: Date
): string {
  if (!opensAt || !closesAt) return "Uploads open soon."
  if (now < new Date(opensAt)) return `Uploads open ${dayAndTime(opensAt)}.`
  return `Uploads closed ${formatInPht(closesAt, "MMM d")}. Missed it? Message the Editorial Board.`
}

// My report (Story 6.2): the member's report for the current semester. The
// state check comes first, before any streamed boundary. The page has no link
// yet (What's mine will add one with the report card); it is reachable by its
// URL.
export default async function ReportPage() {
  const member = await requireActiveMember()
  const term = await getCurrentTerm()

  return (
    <>
      <h1 className="font-heading text-display text-navy">My report</h1>
      {term ? (
        <ReportBody memberId={member.id} term={term} />
      ) : (
        <p className="mt-6 text-base">Report uploads open next semester.</p>
      )}
    </>
  )
}

async function ReportBody({
  memberId,
  term,
}: {
  memberId: string
  term: NonNullable<Awaited<ReturnType<typeof getCurrentTerm>>>
}) {
  const [report, canCreate] = await Promise.all([
    getMyReport(term.id, memberId),
    canCreateReport(),
  ])

  return (
    <section className="mt-6 max-w-3xl">
      <p className="text-sm text-muted-foreground">{termLabel(term)}</p>
      {report ? (
        <div className="mt-3 rounded-lg border border-border p-4">
          <h2 className="text-lg font-semibold">
            Submitted — waiting for review
          </h2>
          <p className="mt-1 text-base break-all">{report.fileName}</p>
        </div>
      ) : canCreate ? (
        <>
          <p className="mt-3 text-base font-semibold">
            Before you upload, check it has:
          </p>
          <ul className="mt-2 list-disc pl-6 text-base">
            {CHECKLIST.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <div className="mt-6">
            <FileUploader
              purpose="report"
              finalize={finalizeReportUploadAction}
            />
          </div>
        </>
      ) : (
        <p className="mt-3 text-base">
          {windowLine(term.opensAt, term.closesAt, new Date())}
        </p>
      )}
    </section>
  )
}
