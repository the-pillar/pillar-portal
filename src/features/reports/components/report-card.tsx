import { StatusBadge, type StatusFamily } from "@/components/status-badge"
import { formatInPht } from "@/lib/time"

import type { ReportItem, ReportStatus } from "../queries"
import { dayAndTime } from "../report-window"
import { semesterLabel, type Semester } from "../terms"

type CardStatus = ReportStatus | "not_submitted"

const BADGE: Record<CardStatus, { label: string; family: StatusFamily }> = {
  not_submitted: { label: "Not submitted", family: "neutral" },
  submitted: { label: "Submitted", family: "progress" },
  needs_revision: { label: "Needs revision", family: "attention" },
  accepted: { label: "Accepted", family: "positive" },
}

// EXPERIENCE.md › Status Lifecycles. A needs-revision card shows its note
// instead of a status line.
const STATUS_LINE: Record<CardStatus, string | null> = {
  not_submitted: "Not submitted yet",
  submitted: "Submitted — waiting for review",
  needs_revision: null,
  accepted: "Accepted. You're done for this semester.",
}

const NOTE_DATE_FORMAT = "MMM d"

/** "1st semester report"; an earlier term adds its school year. */
export function reportTitle(
  semester: Semester,
  academicYear: string,
  withYear: boolean
): string {
  return withYear
    ? `${semesterLabel(semester)} ${academicYear} report`
    : `${semesterLabel(semester)} report`
}

/**
 * The report card (EXPERIENCE.md › Report card): title, status badge, status
 * line, due line, the file and the revision note. `item` is null while the
 * member hasn't submitted; the actions (Open file, Replace file, Upload) are
 * the caller's `children`, since the database decides which to offer.
 */
export function ReportCard({
  semester,
  academicYear,
  earlierTerm,
  item,
  dueLine,
  headingLevel = 3,
  children,
}: {
  semester: Semester
  academicYear: string
  earlierTerm: boolean
  item: ReportItem | null
  dueLine: string | null
  headingLevel?: 2 | 3
  children?: React.ReactNode
}) {
  const status: CardStatus = item?.status ?? "not_submitted"
  const badge = BADGE[status]
  const title = reportTitle(semester, academicYear, earlierTerm)
  const Heading = headingLevel === 2 ? "h2" : "h3"
  const statusLine = STATUS_LINE[status]

  return (
    <div className="rounded-lg bg-card p-card-padding shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading className="font-heading text-heading-sm text-navy">
          {item ? title : `${title} — not submitted yet`}
        </Heading>
        <StatusBadge family={badge.family} label={badge.label} />
      </div>
      {statusLine && item ? (
        <p className="mt-1 text-base">{statusLine}</p>
      ) : null}
      {dueLine ? (
        <p className="mt-1 text-sm text-muted-foreground">{dueLine}</p>
      ) : null}
      {item ? (
        <p className="mt-1 text-sm text-muted-foreground">
          Uploaded {dayAndTime(item.fileUploadedAt)} ·{" "}
          <span className="break-all">{item.fileName}</span>
        </p>
      ) : null}
      {item?.note ? (
        <div className="mt-3 rounded-r-lg border-l-[3px] border-status-attention bg-status-attention-tint px-card-padding py-3">
          <p className="break-words whitespace-pre-line">{item.note.text}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            <span className="sr-only">Sent back by </span>
            {item.note.byName} ·{" "}
            <time dateTime={item.note.at}>
              {formatInPht(item.note.at, NOTE_DATE_FORMAT)}
            </time>
          </p>
        </div>
      ) : null}
      {children ? (
        <div className="mt-3 flex flex-wrap items-start gap-3">{children}</div>
      ) : null}
    </div>
  )
}
