"use client"

import { useEffect, useRef } from "react"

import { StatusDot } from "@/components/status-badge"
import { Button } from "@/components/ui/button"
import { PENDING_STYLE } from "@/lib/pending-style"
import { cn } from "@/lib/utils"

import { taskStatus } from "../status"
import { MoveToSelect } from "./move-to-select"
import { useTaskMove } from "./task-move"
import { TASK_STATUS_ID } from "./task-status-id"

// Task detail's sticky action bar (DESIGN.md › Sticky action bar). Below md,
// and at least 480px tall, it is fixed at the bottom with the home-indicator
// inset; shorter, and from md, it flows in place after the status row.
const BAR_CLASS =
  "grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center md:gap-3 tabbar-fixed:fixed tabbar-fixed:inset-x-0 tabbar-fixed:bottom-0 tabbar-fixed:z-30 tabbar-fixed:max-h-[70svh] tabbar-fixed:overflow-y-auto tabbar-fixed:border-t tabbar-fixed:border-border tabbar-fixed:bg-card tabbar-fixed:px-3 tabbar-fixed:pt-2.5 tabbar-fixed:pb-[calc(10px+env(safe-area-inset-bottom))]"

/**
 * The task's column as a status dot with its label, then the viewer's move
 * controls from the surrounding `TaskMoveProvider`, which owns every move
 * (optimistic column, version, Undo, focus) and offers only what
 * `allowedMoves` lists: **Send for review**, primary, whenever `for_review`
 * is allowed and not shown yet; *Waiting for review* while the task sits in
 * For Review with moves left; and a "Move to…" select. A refused move rolls
 * back with a toast and a refresh. The status isn't a live region: the move's
 * toast announces it. A sent-back task reads "Sent back" until a move is
 * shown: every move clears the note.
 *
 * The status is `#task-status` (TASK_STATUS_ID), where the review controls
 * put focus once their command is saved.
 *
 * `children` lead the action group (I'm on it / Can't take this, or "You're
 * on it."), then come Send for review or Waiting for review and Move to…, then
 * `trailing` (Hand back), passed only while the viewer holds exactly one open
 * slot. `barred` marks the group `data-action-bar`, which globals.css fixes
 * at the bottom below md (hiding the bottom tab bar, one fixed bar at most)
 * and this component sizes into `--action-bar-height` for the content's
 * clearance (`pairMove` seats Move to… beside the trailing control). `lead`
 * sits before the status (the due chip).
 *
 * While a move is saving the controls stay focusable (`aria-disabled`, not
 * `disabled`, which would drop focus to the page) and ignore input. If the
 * select goes away with focus on it (a move that leaves no further moves),
 * focus goes to the status instead.
 */
export function TaskColumnControl({
  sentBack,
  lead,
  children,
  trailing,
  barred = false,
  pairMove = false,
}: {
  /** The task's revision note stands (task detail's revisionNote). */
  sentBack: boolean
  lead?: React.ReactNode
  children?: React.ReactNode
  trailing?: React.ReactNode
  barred?: boolean
  /** Move to… takes the cell beside the trailing control instead of its own row. */
  pairMove?: boolean
}) {
  const owner = useTaskMove()
  if (owner === null)
    throw new Error("TaskColumnControl needs TaskMoveProvider")
  const {
    column,
    shownColumn,
    isPending,
    allowedMoves,
    canSendForReview,
    move,
    sendForReview,
    register,
  } = owner
  const statusRef = useRef<HTMLParagraphElement>(null)
  const status = taskStatus(shownColumn, sentBack && shownColumn === column)
  const hasMoves = allowedMoves.length > 0
  const waiting = hasMoves && shownColumn === "for_review"
  const hadMoves = useRef(hasMoves)
  const barRef = useRef<HTMLDivElement>(null)

  // The bar's height, for the content and scroll padding that clear it.
  useEffect(() => {
    const bar = barRef.current
    if (!barred || !bar || typeof ResizeObserver === "undefined") return
    const root = document.documentElement
    const measure = () =>
      root.style.setProperty("--action-bar-height", `${bar.offsetHeight}px`)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    return () => {
      observer.disconnect()
      root.style.removeProperty("--action-bar-height")
    }
  }, [barred])

  useEffect(() => {
    const lostFocus =
      document.activeElement === null ||
      document.activeElement === document.body
    if (hadMoves.current && !hasMoves && lostFocus) {
      statusRef.current?.focus()
    }
    hadMoves.current = hasMoves
  }, [hasMoves])

  const wide = barred ? "col-span-2 md:col-span-1" : undefined

  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2">
        {lead}
        <p
          ref={statusRef}
          id={TASK_STATUS_ID}
          tabIndex={-1}
          className="flex items-center rounded-sm font-medium outline-offset-4 focus-visible:outline-2"
        >
          <span className="sr-only">Status: </span>
          <StatusDot family={status.family} label={status.label} />
        </p>
      </div>
      {(hasMoves || children || trailing) && (
        <div
          ref={barRef}
          data-action-bar={barred ? "" : undefined}
          className={cn(
            "flex flex-wrap items-center gap-3",
            barred && BAR_CLASS
          )}
        >
          {children}
          {canSendForReview && (
            <Button
              ref={register("send")}
              type="button"
              className={cn("min-h-11", PENDING_STYLE, wide)}
              aria-disabled={isPending || undefined}
              onClick={() => {
                if (!isPending) sendForReview()
              }}
            >
              Send for review
            </Button>
          )}
          {waiting && (
            <p
              ref={register("waiting")}
              tabIndex={-1}
              className={cn(
                "rounded-sm font-medium text-muted-foreground outline-offset-4 focus-visible:outline-2",
                wide
              )}
            >
              Waiting for review
            </p>
          )}
          {hasMoves && (
            <MoveToSelect
              allowedMoves={allowedMoves}
              pending={isPending}
              onMove={(toColumn) => move(toColumn)}
              className={
                barred
                  ? cn(
                      "w-full md:w-auto",
                      !pairMove && "col-span-2 md:col-span-1"
                    )
                  : undefined
              }
            />
          )}
          {trailing}
        </div>
      )}
    </div>
  )
}
