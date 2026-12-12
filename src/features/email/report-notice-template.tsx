import { Fragment } from "react"

import { EmailShell, EmailText } from "./shell"
import type { EmailTemplate } from "./templates"

const SEMESTERS: Record<string, string> = {
  "1st_sem": "1st semester",
  "2nd_sem": "2nd semester",
}

// The payload `public.send_back_report` freezes: `report_id`, `school_year`,
// `semester`, `by_name` (the reviewer), `note_excerpt` (at most 600
// characters, "…" when cut) and `revision_note_at`.
function read(payload: Record<string, unknown>) {
  if (
    typeof payload.note_excerpt !== "string" ||
    typeof payload.by_name !== "string" ||
    typeof payload.school_year !== "string" ||
    typeof payload.semester !== "string"
  ) {
    throw new Error("report_notice: bad payload")
  }
  return {
    byName: payload.by_name,
    term: `${SEMESTERS[payload.semester] ?? payload.semester} ${payload.school_year}`,
    excerpt: payload.note_excerpt,
  }
}

const HEADING = "Your report needs revision"

/**
 * The report notice (Story 6.5): a reviewer sent a report back, with their
 * note and a link to My report, where the file can be replaced.
 */
export const reportNoticeTemplate: EmailTemplate = {
  subject: (payload) => {
    read(payload)
    return HEADING
  },
  element: (payload) => {
    const { byName, term, excerpt } = read(payload)
    const intro = `${byName} sent back your ${term} report with a note:`
    const lines = excerpt.split(/\r\n|\r|\n/)
    return (
      <EmailShell
        preview={intro}
        heading={HEADING}
        cta={{ label: "Open My report", path: "/dashboard/report" }}
        audience="staff"
      >
        <EmailText>{intro}</EmailText>
        <EmailText>
          {lines.map((line, i) => (
            <Fragment key={i}>
              {i > 0 && <br />}
              {line}
            </Fragment>
          ))}
        </EmailText>
        <EmailText>Fix what it names, then replace your file.</EmailText>
      </EmailShell>
    )
  },
}
