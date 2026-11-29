"use client"

import { useEffect, useRef, useState } from "react"

// A removal this soon after a click in the row is the row's own action.
const OWN_ACTION_MS = 10_000

type Note = { id: string; title: string; at: number }

/**
 * A queue kept live (Story 8.22): a refresh brings new server rows, and this
 * keeps what the reader is looking at steady.
 *
 * Order: rows keep the place they first rendered in, and new rows join at the
 * end. A full page load starts again from the server's order.
 *
 * Focus: when someone else's change removes the row that has focus, focus
 * falls to the page. It goes to the neighbor instead (the next row still
 * there, else the previous), else to the queue's heading, and one polite
 * message says "<title> left the queue.", held while the tab is hidden and
 * said once it is shown. A row's own action (Mark done, Reassign) moves focus
 * itself and says its own piece (a toast), so a row that had a button
 * clicked in it in the last 10 seconds is left alone: no focus move, no message. A row's button
 * can also be taken away by the same commit that removes the row, and
 * KeepFocusOnTarget then moves focus to the neighbor before this hook looks;
 * a row focused a moment before still gets its message.
 *
 * `rowId` is the row element's DOM id (it needs `tabIndex={-1}`), and
 * `headingId` the heading's (also focusable).
 */
export function useLiveQueue<T>({
  items,
  getId,
  getTitle,
  rowId,
  headingId,
}: {
  items: readonly T[]
  getId: (item: T) => string
  getTitle: (item: T) => string
  rowId: (item: T) => string
  headingId: string
}): { items: T[]; status: string } {
  const [order, setOrder] = useState<string[]>(() => items.map(getId))
  const ids = items.map(getId)
  const known = new Set(order)
  const present = new Set(ids)
  const nextOrder = [
    ...order.filter((id) => present.has(id)),
    ...ids.filter((id) => !known.has(id)),
  ]
  if (nextOrder.join("\n") !== order.join("\n")) setOrder(nextOrder)

  const byId = new Map(items.map((item) => [getId(item), item]))
  const ordered = nextOrder.flatMap((id) => {
    const item = byId.get(id)
    return item === undefined ? [] : [item]
  })

  const [status, setStatus] = useState("")
  const focused = useRef<Note | null>(null)
  // The row focus just left (a focus move can come with the removal).
  const departed = useRef<Note | null>(null)
  // Row id -> when a button was last clicked in it.
  const acted = useRef(new Map<string, number>())
  const previous = useRef<{ id: string; rowId: string }[]>([])
  const held = useRef<string | null>(null)
  // The latest props, for the listeners below.
  const latest = useRef({ ordered, getId, getTitle, rowId })
  useEffect(() => {
    latest.current = { ordered, getId, getTitle, rowId }
  })

  // Which row holds focus, noted as focus moves.
  useEffect(() => {
    function onFocusIn(event: FocusEvent) {
      const target = event.target
      const {
        ordered: rows,
        getId: id,
        getTitle: title,
        rowId: dom,
      } = latest.current
      const row =
        target instanceof Element
          ? rows.find((candidate) => {
              const element = document.getElementById(dom(candidate))
              return element !== null && element.contains(target)
            })
          : undefined
      if (focused.current !== null) {
        departed.current = { ...focused.current, at: Date.now() }
      }
      focused.current = row
        ? { id: id(row), title: title(row), at: Date.now() }
        : null
    }
    // A button clicked in a row is the row's own action.
    function onClick(event: MouseEvent) {
      const target = event.target
      if (!(target instanceof Element) || !target.closest("button")) return
      const now = Date.now()
      const { ordered: rows, getId: id, rowId: dom } = latest.current
      for (const candidate of rows) {
        const element = document.getElementById(dom(candidate))
        if (element?.contains(target)) acted.current.set(id(candidate), now)
      }
      for (const [key, at] of acted.current) {
        if (now - at >= OWN_ACTION_MS) acted.current.delete(key)
      }
    }
    function onVisibilityChange() {
      if (document.hidden || held.current === null) return
      setStatus(held.current)
      held.current = null
    }
    document.addEventListener("focusin", onFocusIn)
    document.addEventListener("click", onClick, true)
    document.addEventListener("visibilitychange", onVisibilityChange)
    return () => {
      document.removeEventListener("focusin", onFocusIn)
      document.removeEventListener("click", onClick, true)
      document.removeEventListener("visibilitychange", onVisibilityChange)
    }
  }, [])

  const key = nextOrder.join("\n")
  useEffect(() => {
    const before = previous.current
    const rows = latest.current.ordered.map((item) => ({
      id: latest.current.getId(item),
      rowId: latest.current.rowId(item),
    }))
    previous.current = rows

    const gone = (note: Note | null) =>
      note !== null && !rows.some((row) => row.id === note.id)
    const recent = departed.current
    departed.current = null
    const note = gone(focused.current)
      ? focused.current
      : gone(recent) && recent !== null && Date.now() - recent.at < 1000
        ? recent
        : null
    if (note === null) return
    if (focused.current?.id === note.id) focused.current = null
    // The row's own action moved focus and said its piece.
    const clickedAt = acted.current.get(note.id)
    acted.current.delete(note.id)
    if (clickedAt !== undefined && Date.now() - clickedAt < OWN_ACTION_MS)
      return
    const active = document.activeElement
    const fell = active === null || active === document.body

    const still = new Set(rows.map((row) => row.id))
    const at = before.findIndex((row) => row.id === note.id)
    const neighbour =
      before
        .slice(at + 1)
        .find(
          (row) => still.has(row.id) && document.getElementById(row.rowId)
        ) ??
      before
        .slice(0, Math.max(at, 0))
        .reverse()
        .find((row) => still.has(row.id) && document.getElementById(row.rowId))
    if (fell) {
      ;(
        (neighbour ? document.getElementById(neighbour.rowId) : null) ??
        document.getElementById(headingId)
      )?.focus()
    }

    const message = `${note.title} left the queue.`
    if (document.hidden) {
      held.current = message
    } else {
      setStatus(message)
    }
  }, [key, headingId])

  return { items: ordered, status }
}
