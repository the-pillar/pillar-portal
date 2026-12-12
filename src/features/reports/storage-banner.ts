import "server-only"

import type { AdminBanner } from "@/lib/admin-banners"

import { getReportStorage, type ReportStorage } from "./queries"
import { storageFilling, storagePercent } from "./report-storage"

/**
 * The Storage filling banner (EXPERIENCE.md) for `storage`, or null under
 * 80% used. `since` is `now`: the database keeps no record of when the
 * threshold was crossed, so the bar sorts after the older outages.
 */
export function storageBannerOf(
  storage: ReportStorage,
  now: Date
): AdminBanner | null {
  if (!storageFilling(storage)) return null
  const percent = Math.floor(storagePercent(storage))
  return {
    id: "report-storage-filling",
    family: "attention",
    text: `Report storage is ${percent}% full. Ask members to use links instead of screenshots for proof.`,
    since: now.toISOString(),
  }
}

/**
 * The banner source (Story 6.4): shown to admins only, since
 * `report_storage_status` returns no row to anyone else. A failed read
 * throws; the slot records it and skips this source.
 */
export async function storageBanner(): Promise<AdminBanner[]> {
  const storage = await getReportStorage()
  const banner = storage ? storageBannerOf(storage, new Date()) : null
  return banner ? [banner] : []
}
