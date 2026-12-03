import { Fragment } from "react"

import { EmailShell, EmailText } from "./shell"
import type { EmailTemplate } from "./templates"

// The payload `public.send_back_task` freezes: `task_id`, `title`, `by_name`
// (the approver), `note_excerpt` (at most 600 characters, "…" when cut) and
// `revision_note_at`.
function read(payload: Record<string, unknown>) {
  const taskId = String(payload.task_id)
  const title = String(payload.title)
  const byName = String(payload.by_name)
  if (typeof payload.note_excerpt !== "string") {
    throw new Error("sent_back: bad note_excerpt")
  }
  return { taskId, title, byName, excerpt: payload.note_excerpt }
}

/**
 * The Sent back email (ticket 5): the approver's note, and a link to read it
 * in full on the task.
 */
export const sentBackTemplate: EmailTemplate = {
  subject: (payload) => `Sent back: ${read(payload).title}`,
  element: (payload) => {
    const { taskId, title, byName, excerpt } = read(payload)
    const intro = `${byName} sent back ${title} with a note:`
    const lines = excerpt.split(/\r\n|\r|\n/)
    return (
      <EmailShell
        preview={intro}
        heading={title}
        cta={{ label: "Open the task", path: `/dashboard/tasks/${taskId}` }}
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
        <EmailText>Read the full note and update your work there.</EmailText>
      </EmailShell>
    )
  },
}
