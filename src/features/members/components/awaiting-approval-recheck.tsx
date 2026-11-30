"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"

const MIN_GAP_MS = 1000

/**
 * Renders nothing. While Awaiting approval is on screen, it refreshes the
 * page when the tab comes back into view (`visibilitychange` to visible) or
 * the window regains focus, at most once a second, since a tab switch fires
 * both. The login page's own redirect then sends an approved member on to
 * `next`; one still pending sees the same notice.
 */
export function AwaitingApprovalRecheck() {
  const router = useRouter()

  useEffect(() => {
    let last = Number.NEGATIVE_INFINITY
    function recheck() {
      if (document.visibilityState !== "visible") return
      const now = Date.now()
      if (now - last < MIN_GAP_MS) return
      last = now
      router.refresh()
    }
    document.addEventListener("visibilitychange", recheck)
    window.addEventListener("focus", recheck)
    return () => {
      document.removeEventListener("visibilitychange", recheck)
      window.removeEventListener("focus", recheck)
    }
  }, [router])

  return null
}
