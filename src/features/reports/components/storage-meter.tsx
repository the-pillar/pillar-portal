import { MeterBar } from "@/components/meter-bar"
import { cn } from "@/lib/utils"

import type { ReportStorage } from "../queries"
import { storageFilling, storageLine, storagePercent } from "../report-storage"

/**
 * The storage meter (EXPERIENCE.md › Storage meter): the quota meter's bar
 * and a line of text, "<used> / 400 MB · about <n> more reports at the
 * current average" (the estimate waits for 10 stored reports). The bar turns
 * to the attention color from 80%; the figures are visible text.
 */
export function StorageMeter({
  storage,
  className,
}: {
  storage: ReportStorage
  className?: string
}) {
  const { used, estimate } = storageLine(storage)
  return (
    <div
      className={cn("flex flex-wrap items-center gap-x-3 gap-y-2", className)}
    >
      <MeterBar
        percent={storagePercent(storage)}
        attention={storageFilling(storage)}
      />
      <p className="text-sm text-foreground">
        {used}
        {estimate ? (
          <span className="text-muted-foreground"> · {estimate}</span>
        ) : null}
      </p>
    </div>
  )
}
