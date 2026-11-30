"use client"

import { useEffect } from "react"

/**
 * The one-line first-run hint on Task detail (EXPERIENCE.md › Staff first-run
 * card): muted body text above "Role slots", with no card. The page renders
 * it only while the staff card is open and the viewer may answer a slot. It
 * counts as the card being shown, so it records `first_run_shown` whenever it
 * renders unshown; `respond_to_slot` closes the card and the hint together.
 * A failed write is ignored.
 */
export function FirstRunHint({
  shown,
  record,
}: {
  /** `first_run_shown`: the card has been shown before. */
  shown: boolean
  record: (step: "first_run_shown") => Promise<unknown>
}) {
  useEffect(() => {
    if (shown) return
    void Promise.resolve(record("first_run_shown")).catch(() => undefined)
  }, [shown, record])

  return (
    <p className="mt-6 text-muted-foreground">
      New here? Tap <strong>I&apos;m on it</strong> to take this task. When
      it&apos;s ready, add your link and tap <strong>Send for review</strong>.
    </p>
  )
}
