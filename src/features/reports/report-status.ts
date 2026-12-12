import type { StatusFamily } from "@/components/status-badge"

import type { ReportStatus } from "./queries"

/** A report's status, or "not_submitted" for a member with no report. */
export type CardStatus = ReportStatus | "not_submitted"

/** The status badge's label and family, shared by the member's report card
 *  and the admin table. */
export const REPORT_BADGE: Record<
  CardStatus,
  { label: string; family: StatusFamily }
> = {
  not_submitted: { label: "Not submitted", family: "neutral" },
  submitted: { label: "Submitted", family: "progress" },
  needs_revision: { label: "Needs revision", family: "attention" },
  accepted: { label: "Accepted", family: "positive" },
}
