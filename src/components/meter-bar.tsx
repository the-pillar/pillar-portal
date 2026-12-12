import { cn } from "@/lib/utils"

/** The fill turns to the attention color from this share of the limit. */
export const METER_ATTENTION_PERCENT = 80

/**
 * The 120 × 8 px meter bar (EXPERIENCE.md › Quota meter, Storage meter): a
 * navy fill on a muted track, in the attention color from 80%. Decoration
 * only (`aria-hidden`): the caller shows the figures as text. `percent`
 * is clamped to 0–100.
 */
export function MeterBar({
  percent,
  attention,
}: {
  percent: number
  attention: boolean
}) {
  const fill = Math.max(0, Math.min(100, percent))
  return (
    <div
      aria-hidden="true"
      className="h-2 w-30 shrink-0 overflow-hidden rounded-full bg-muted"
    >
      <div
        data-fill={attention ? "attention" : "normal"}
        className={cn(
          "h-full rounded-full",
          attention ? "bg-status-attention" : "bg-navy"
        )}
        style={{ width: `${fill}%` }}
      />
    </div>
  )
}
