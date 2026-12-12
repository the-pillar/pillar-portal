"use client"

import { useOptimistic, useTransition } from "react"
import { useRouter } from "next/navigation"

import { FilterChips, type FilterChipData } from "@/components/filter-chips"
import { cn } from "@/lib/utils"

import {
  ALL_SECTIONS,
  pickTerm,
  reportsHref,
  type ReportFilters,
  type StatusFilter,
  type TermOption,
} from "../report-table"
import { semesterLabel, SEMESTERS } from "../terms"

const SELECT =
  "min-h-11 w-full rounded-lg border border-input bg-white px-2.5 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:text-sm"

const MEMBERS = { singular: "member", plural: "members" }

/**
 * The table's filters (EXPERIENCE.md › Report table): Academic year,
 * Semester and Section as native selects, and Status as chips with counts.
 * Each change pushes the URL (so Back returns to the previous filter and a
 * reload keeps the rows) inside a transition, and resets the page.
 */
export function ReportFilterBar({
  terms,
  current,
  filters,
  sections,
  chips,
}: {
  terms: readonly TermOption[]
  current: TermOption | null
  filters: Pick<ReportFilters, "term" | "section" | "status">
  sections: readonly { value: string; label: string }[]
  chips: readonly FilterChipData[]
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  // The chosen filters hold until the navigation commits, so a second change
  // made first builds on the first, and the controls never snap back.
  const [shown, setShown] = useOptimistic(filters)

  function go(
    next: Partial<Pick<ReportFilters, "term" | "section" | "status">>
  ) {
    const merged = { ...shown, ...next }
    const href = reportsHref({ ...merged, page: 1 }, current)
    startTransition(() => {
      setShown(merged)
      router.push(href, { scroll: false })
    })
  }

  const years = [...new Set(terms.map((term) => term.academicYear))]
  const semesters = SEMESTERS.filter((semester) =>
    terms.some(
      (term) =>
        term.academicYear === shown.term.academicYear &&
        term.semester === semester
    )
  )

  return (
    <div className={cn(pending && "opacity-70")} aria-busy={pending}>
      <div className="grid grid-cols-2 gap-3 sm:max-w-2xl sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Academic year
          <select
            className={SELECT}
            value={shown.term.academicYear}
            onChange={(event) => {
              const term = pickTerm(
                terms,
                event.target.value,
                shown.term.semester
              )
              if (term) go({ term })
            }}
          >
            {years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Semester
          <select
            className={SELECT}
            value={shown.term.semester}
            onChange={(event) => {
              const term = pickTerm(
                terms,
                shown.term.academicYear,
                event.target.value as TermOption["semester"]
              )
              if (term) go({ term })
            }}
          >
            {semesters.map((semester) => (
              <option key={semester} value={semester}>
                {semesterLabel(semester)}
              </option>
            ))}
          </select>
        </label>
        <label className="col-span-2 flex flex-col gap-1 text-sm font-medium sm:col-span-1">
          Section
          <select
            className={SELECT}
            value={shown.section}
            onChange={(event) => go({ section: event.target.value })}
          >
            <option value={ALL_SECTIONS}>All sections</option>
            {sections.map((section) => (
              <option key={section.value} value={section.value}>
                {section.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="-mx-1 mt-3">
        <FilterChips
          chips={chips}
          value={shown.status}
          onChange={(value) => go({ status: value as StatusFilter })}
          label="Filter reports by status"
          noun={MEMBERS}
        />
      </div>
    </div>
  )
}
