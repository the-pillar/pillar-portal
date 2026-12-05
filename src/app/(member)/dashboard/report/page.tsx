import type { Metadata } from "next"

import { requireActiveMember } from "@/features/members"
import { getReportSlot, ReportSlot } from "@/features/reports"

export const metadata: Metadata = {
  title: "My report",
}

// My report: the member's report for the current semester, and any earlier
// one still needing revision. The state check comes first, before any
// streamed boundary. What's mine's My report section links here to upload.
export default async function ReportPage() {
  const member = await requireActiveMember()
  const slot = await getReportSlot(member.id)

  return (
    <>
      <h1 className="font-heading text-display text-navy">My report</h1>
      <ReportSlot slot={slot} mode="page" />
    </>
  )
}
