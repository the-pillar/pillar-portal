"use client"

import { useEffect } from "react"
import type { RealtimeChannel } from "@supabase/supabase-js"
import { useRouter } from "next/navigation"

import { createClient } from "@/lib/supabase/client"

export const TASK_CHANGES_TOPIC = "task-changes"

const REFRESH_DELAY_MS = 300
// A steady stream of events can't hold a refresh off for longer than this.
const REFRESH_MAX_WAIT_MS = 2000
// Live mode: a hidden tab refreshes at most this often, and a refresh held by
// an open dialog or menu looks again this often.
const HIDDEN_REFRESH_EVERY_MS = 60_000
const HOLD_RETRY_MS = 1000
const OVERLAY_SELECTOR = '[role="dialog"],[role="alertdialog"],[role="menu"]'

/**
 * Keeps an open Board or Task detail current (AD-14): joins the private
 * `task-changes` channel and, on any change to `tasks` or `task_assignments`
 * (and, with `deliverableLinks`, `task_deliverable_links`), re-reads the page with a debounced `router.refresh()`. The event is only a signal; its
 * payload is never read, so what the Board shows still comes from the
 * server's RLS-gated queries.
 *
 * The channel is private (a `realtime.messages` policy lets active members
 * join and nobody send), which is what makes Realtime reject an anonymous
 * join. `setAuth()` runs first because the join payload carries the access
 * token as it stood at `subscribe()`; without it the first join goes out as
 * anon. Coming back after a drop (a second SUBSCRIBED) refreshes once, since
 * events in the gap were missed.
 *
 * A hidden tab doesn't refresh; it refreshes once when it is shown again if
 * anything changed meanwhile. With `live` (Admin home and Tasks, Story 8.22)
 * a hidden tab refreshes too, at most once a minute, and once more when it is
 * shown if a change came in meanwhile; and a refresh waits while a dialog,
 * alertdialog or menu is open, looking again every second. The DOM answers
 * that, not React state: Radix unmounts closed content, so one is present
 * exactly while it is open. realtime-js hands back an existing channel with
 * the same topic, even one still leaving after an earlier Board unmounted, and
 * joining that one would do nothing, so a leftover is removed first.
 */
export function TaskChangesRefresher({
  deliverableLinks = false,
  live = false,
}: {
  /** Task detail also listens to `task_deliverable_links`; the Board doesn't. */
  deliverableLinks?: boolean
  /** Admin home and Tasks: also refresh while hidden, and wait for a dialog. */
  live?: boolean
}) {
  const router = useRouter()

  useEffect(() => {
    const supabase = createClient()
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let firstEventAt: number | undefined
    let channel: RealtimeChannel | undefined
    let joinedBefore = false
    let changedWhileHidden = false

    let lastRefreshAt = 0

    // Live mode's one path to a refresh: held by an open dialog or menu, and
    // throttled while the tab is hidden.
    function attempt() {
      timer = undefined
      firstEventAt = undefined
      if (document.querySelector(OVERLAY_SELECTOR)) {
        timer = setTimeout(attempt, HOLD_RETRY_MS)
        return
      }
      if (document.hidden) {
        const wait = lastRefreshAt + HIDDEN_REFRESH_EVERY_MS - Date.now()
        if (wait > 0) {
          changedWhileHidden = true
          timer = setTimeout(attempt, wait)
          return
        }
      }
      changedWhileHidden = false
      lastRefreshAt = Date.now()
      router.refresh()
    }

    function refreshNow() {
      if (live) {
        attempt()
        return
      }
      timer = undefined
      firstEventAt = undefined
      if (document.hidden) {
        changedWhileHidden = true
        return
      }
      router.refresh()
    }

    function refresh() {
      const now = Date.now()
      firstEventAt ??= now
      clearTimeout(timer)
      const untilMaxWait = firstEventAt + REFRESH_MAX_WAIT_MS - now
      timer = setTimeout(
        refreshNow,
        Math.max(0, Math.min(REFRESH_DELAY_MS, untilMaxWait))
      )
    }

    function onVisibilityChange() {
      if (document.hidden || !changedWhileHidden) return
      if (live) {
        clearTimeout(timer)
        attempt()
        return
      }
      changedWhileHidden = false
      router.refresh()
    }
    document.addEventListener("visibilitychange", onVisibilityChange)

    async function join() {
      try {
        await supabase.realtime.setAuth()
      } catch {
        // No live updates without a token; the Board still works.
        return
      }
      if (cancelled) return

      const leftover = supabase
        .getChannels()
        .find((existing) => existing.topic === `realtime:${TASK_CHANGES_TOPIC}`)
      if (leftover) {
        await supabase.removeChannel(leftover)
        if (cancelled) return
      }

      channel = supabase
        .channel(TASK_CHANGES_TOPIC, { config: { private: true } })
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "tasks" },
          () => refresh()
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "task_assignments" },
          () => refresh()
        )
      if (deliverableLinks) {
        channel = channel.on(
          "postgres_changes",
          { event: "*", schema: "public", table: "task_deliverable_links" },
          () => refresh()
        )
      }

      channel.subscribe((status) => {
        if (status !== "SUBSCRIBED") return
        if (joinedBefore) refresh()
        joinedBefore = true
      })
    }
    void join()

    return () => {
      cancelled = true
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", onVisibilityChange)
      if (channel) void supabase.removeChannel(channel)
    }
  }, [router, deliverableLinks, live])

  return null
}
