import { METER_ATTENTION_PERCENT } from "@/components/meter-bar"

import type { ReportStorage } from "./queries"

const MB = 1024 * 1024

/** The average needs this many stored reports before the estimate shows. */
export const MIN_REPORTS_FOR_ESTIMATE = 10

/** Share of the limit used, 0 to 100 (more when over). */
export function storagePercent(storage: ReportStorage): number {
  if (storage.limitBytes <= 0) return 100
  return (storage.usedBytes / storage.limitBytes) * 100
}

/** Attention color and the Storage filling banner, from 80% used. */
export function storageFilling(storage: ReportStorage): boolean {
  return (
    storage.limitBytes <= 0 ||
    storage.usedBytes * 100 >= storage.limitBytes * METER_ATTENTION_PERCENT
  )
}

/**
 * The meter's line (EXPERIENCE.md › Storage meter): "212 / 400 MB", then
 * "about <n> more reports at the current average" once 10 or more reports are
 * stored. Display only.
 */
export function storageLine(storage: ReportStorage): {
  used: string
  estimate: string | null
} {
  const used = `${Math.round(storage.usedBytes / MB)} / ${Math.round(storage.limitBytes / MB)} MB`
  if (
    storage.storedReports < MIN_REPORTS_FOR_ESTIMATE ||
    storage.averageBytes <= 0
  ) {
    return { used, estimate: null }
  }
  const more = Math.max(
    0,
    Math.floor((storage.limitBytes - storage.usedBytes) / storage.averageBytes)
  )
  return {
    used,
    estimate: `about ${more} more ${more === 1 ? "report" : "reports"} at the current average`,
  }
}
