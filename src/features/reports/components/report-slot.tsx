import Link from "next/link"

import { Button } from "@/components/ui/button"
import { DOCX_TYPE, FileUploader } from "@/features/files"

import { finalizeReportUploadAction, replaceReportFileAction } from "../actions"
import type { ReportItem, ReportSlotData } from "../queries"
import { dueLine, isWindowOpen, windowLine } from "../report-window"
import { termLabel } from "../terms"
import { ReportCard } from "./report-card"
import { ReportFileButton } from "./report-file-button"

// The review checklist's five items, in its words (EXPERIENCE.md › Report
// uploader).
const CHECKLIST = [
  "Name",
  "Position",
  'Signature (your own, under "Prepared by")',
  "At least 3 tasks each month",
  "Proof for each output (a link or a screenshot)",
]

const REPORT_PAGE_HREF = "/dashboard/report"

/**
 * The member's report on What's mine and My report (EXPERIENCE.md › Report
 * card): the current term's card, or the first-upload checklist and uploader
 * on My report, or a link to it on What's mine, or the window line; then
 * every earlier report still needing revision. Display only: Upload shows
 * when `can_create_report` says so and Replace file when `report_capabilities`
 * does; the window lines are the fallback copy.
 */
export function ReportSlot({
  slot,
  mode,
  now = new Date(),
}: {
  slot: ReportSlotData
  mode: "whats-mine" | "page"
  now?: Date
}) {
  const { term, current, earlier, canCreate } = slot
  const open = term ? isWindowOpen(term.opensAt, term.closesAt, now) : false

  function actions(item: ReportItem) {
    return (
      <>
        {item.canReplace ? (
          <FileUploader
            purpose="report"
            targetId={item.id}
            label="Replace file"
            variant="button"
            finalize={replaceReportFileAction.bind(null, {
              reportId: item.id,
              fileVersion: item.fileVersion,
            })}
            confirm={
              item.status === "accepted"
                ? {
                    title: "Replace your accepted report?",
                    body: "It goes back to waiting for review.",
                    action: "Replace file",
                  }
                : undefined
            }
          />
        ) : null}
        <ReportFileButton
          reportId={item.id}
          download={item.fileMime === DOCX_TYPE}
          fileName={item.fileName}
        />
      </>
    )
  }

  const level = mode === "page" ? 2 : 3
  // The checklist shows once on My report, above whatever the member can
  // upload or replace.
  const showChecklist =
    mode === "page" &&
    ((!current && canCreate) ||
      current?.canReplace === true ||
      earlier.some((item) => item.canReplace))
  const checklist = showChecklist ? (
    <div>
      <p className="text-base font-semibold">
        Before you upload, check it has:
      </p>
      <ul className="mt-2 list-disc pl-6 text-base">
        {CHECKLIST.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  ) : null

  const body = (
    <div className="flex flex-col gap-3">
      {checklist}
      {term ? (
        current ? (
          <ReportCard
            semester={term.semester}
            academicYear={term.academicYear}
            earlierTerm={false}
            item={current}
            dueLine={
              open && current.status === "needs_revision" && term.closesAt
                ? dueLine(term.closesAt, now)
                : null
            }
            headingLevel={level}
          >
            {actions(current)}
          </ReportCard>
        ) : canCreate ? (
          mode === "page" ? (
            <>
              <ReportCard
                semester={term.semester}
                academicYear={term.academicYear}
                earlierTerm={false}
                item={null}
                dueLine={term.closesAt ? dueLine(term.closesAt, now) : null}
                headingLevel={level}
              />
              <div className="mt-3">
                <FileUploader
                  purpose="report"
                  finalize={finalizeReportUploadAction}
                />
              </div>
            </>
          ) : (
            <ReportCard
              semester={term.semester}
              academicYear={term.academicYear}
              earlierTerm={false}
              item={null}
              dueLine={term.closesAt ? dueLine(term.closesAt, now) : null}
              headingLevel={level}
            >
              <Button asChild className="min-h-11">
                <Link href={REPORT_PAGE_HREF}>Upload</Link>
              </Button>
            </ReportCard>
          )
        ) : (
          <p className="text-base">
            {windowLine(term.opensAt, term.closesAt, now)}
          </p>
        )
      ) : (
        <p className="text-base">Report uploads open next semester.</p>
      )}
      {earlier.map((item) => (
        <ReportCard
          key={item.id}
          semester={item.semester}
          academicYear={item.academicYear}
          earlierTerm
          item={item}
          dueLine={null}
          headingLevel={level}
        >
          {actions(item)}
        </ReportCard>
      ))}
    </div>
  )

  if (mode === "page") {
    return (
      <section className="mt-6 max-w-3xl">
        {term ? (
          <p className="mb-3 text-sm text-muted-foreground">
            {termLabel(term)}
          </p>
        ) : null}
        {body}
      </section>
    )
  }

  return (
    <section aria-labelledby="my-report-heading">
      <h2
        id="my-report-heading"
        className="font-heading text-heading-sm text-navy"
      >
        My report
      </h2>
      <div className="mt-3">{body}</div>
    </section>
  )
}
