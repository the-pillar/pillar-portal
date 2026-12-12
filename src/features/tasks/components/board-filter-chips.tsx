"use client"

import { FilterChips, type FilterChipData } from "@/components/filter-chips"

export type { FilterChipData }

const TASKS = { singular: "task", plural: "tasks" }

/**
 * The Board's and Planner's filter chips: the shared chips, a radio group
 * named "Filter tasks" counting tasks.
 */
export function BoardFilterChips({
  chips,
  value,
  onChange,
}: {
  chips: readonly FilterChipData[]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <FilterChips
      chips={chips}
      value={value}
      onChange={onChange}
      label="Filter tasks"
      noun={TASKS}
    />
  )
}
