import type { Metadata } from "next"

import {
  formatWindowTime,
  getCurrentTerm,
  ReportWindowForm,
  StartSemesterForm,
  termLabel,
  windowStatus,
} from "@/features/reports"

import { requireAdmin } from "../../require-admin"

export const metadata: Metadata = {
  title: "Reports",
}

// The current semester and its report collection window (Story 6.1). The
// admin check comes first, before any streamed boundary; create_term and
// set_report_window are the actual authority (AD-4).
export default async function AdminReportsPage() {
  await requireAdmin()
  const term = await getCurrentTerm()
  const status = term
    ? windowStatus(term.opensAt, term.closesAt, new Date())
    : null

  return (
    <>
      <h1 className="font-heading text-display text-navy">Reports</h1>
      {term ? (
        <>
          <section className="mt-6 max-w-3xl">
            <h2 className="text-lg font-semibold">Current semester</h2>
            <p className="mt-1 text-base">{termLabel(term)}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {term.opensAt && term.closesAt
                ? `Opens ${formatWindowTime(term.opensAt)} · Closes ${formatWindowTime(term.closesAt)}`
                : "Collection window not set — uploads stay closed."}
            </p>
            {status ? (
              <p className="mt-1 text-sm font-semibold">{status}</p>
            ) : null}
            <h2 className="mt-6 text-lg font-semibold">Collection window</h2>
            <ReportWindowForm
              key={`${term.opensAt}|${term.closesAt}`}
              opensAt={term.opensAt}
              closesAt={term.closesAt}
            />
          </section>
          <section className="mt-8 max-w-3xl">
            <h2 className="text-lg font-semibold">Start new semester</h2>
            <StartSemesterForm
              key={termLabel(term)}
              current={{
                academicYear: term.academicYear,
                semester: term.semester,
              }}
            />
          </section>
        </>
      ) : (
        <section className="mt-6 max-w-3xl">
          <p className="text-base">No semester started yet.</p>
          <StartSemesterForm current={null} />
        </section>
      )}
    </>
  )
}
