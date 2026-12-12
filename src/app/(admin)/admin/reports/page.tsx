import { Suspense } from "react"
import type { Metadata } from "next"
import { after } from "next/server"

import {
  formatWindowTime,
  getCurrentTerm,
  getReportStorage,
  ReportsTableSection,
  ReportWindowForm,
  SemesterSettings,
  StartSemesterForm,
  StorageMeter,
  termLabel,
  windowStatus,
} from "@/features/reports"
import { recordErrorEvent } from "@/lib/record-error-event"

import { requireAdmin } from "../../require-admin"

export const metadata: Metadata = {
  title: "Reports",
}

// The reports table (Story 6.4) over the current semester and its collection
// window (Story 6.1). The admin check comes first, before any streamed
// boundary; create_term, set_report_window and the RLS-gated reads are the
// actual authority (AD-4).
export default async function AdminReportsPage({
  searchParams,
}: PageProps<"/admin/reports">) {
  const admin = await requireAdmin()
  const term = await getCurrentTerm()
  const status = term
    ? windowStatus(term.opensAt, term.closesAt, new Date())
    : null
  const params = await searchParams

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h1 className="font-heading text-display text-navy">Reports</h1>
        <Suspense fallback={null}>
          <StorageMeterSlot />
        </Suspense>
      </div>
      {term ? (
        <>
          <section
            aria-labelledby="current-semester-heading"
            className="mt-6 rounded-lg bg-card p-card-padding shadow-card"
          >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <h2
                id="current-semester-heading"
                className="font-heading text-heading-sm text-navy"
              >
                {termLabel(term)}
              </h2>
              {status ? (
                <p className="text-sm font-semibold">{status}</p>
              ) : null}
              <p className="text-sm text-muted-foreground">
                {term.opensAt && term.closesAt
                  ? `Opens ${formatWindowTime(term.opensAt)} · Closes ${formatWindowTime(term.closesAt)}`
                  : "Collection window not set — uploads stay closed."}
              </p>
              <SemesterSettings defaultOpen={!term.opensAt || !term.closesAt}>
                <div>
                  <h3 className="text-lg font-semibold">Collection window</h3>
                  <ReportWindowForm
                    key={`${term.opensAt}|${term.closesAt}`}
                    opensAt={term.opensAt}
                    closesAt={term.closesAt}
                  />
                </div>
                <div>
                  <h3 className="text-lg font-semibold">Start new semester</h3>
                  <StartSemesterForm
                    key={termLabel(term)}
                    current={{
                      academicYear: term.academicYear,
                      semester: term.semester,
                    }}
                  />
                </div>
              </SemesterSettings>
            </div>
          </section>
          <Suspense fallback={<TableSkeleton />}>
            <ReportsTableSection params={params} viewerId={admin.id} />
          </Suspense>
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

// A failed storage read is recorded and leaves the meter out.
async function StorageMeterSlot() {
  const storage = await getReportStorage().catch((error: unknown) => {
    after(() =>
      recordErrorEvent(error, { route: "render (admin)/admin/reports" })
    )
    return null
  })
  return storage ? <StorageMeter storage={storage} /> : null
}

function TableSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="mt-6 h-64 animate-pulse rounded-lg bg-muted"
    />
  )
}
