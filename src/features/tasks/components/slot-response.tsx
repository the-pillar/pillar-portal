"use client"

import { toast } from "@/components/ui/toast"

import { Button } from "@/components/ui/button"
import { PENDING_STYLE } from "@/lib/pending-style"
import { useCommand } from "@/lib/use-command"
import { cn } from "@/lib/utils"

import { respondToSlotAction } from "../actions"
import { taskErrorMessage } from "../errors"
import type { TaskColumn } from "../status"
import { handedBackCopy, HandBackForm } from "./hand-back-form"
import { useTaskMove } from "./task-move"
import { useHandBackPanel } from "./use-hand-back-panel"

// An I'm on it on a To Do task also moves it to Doing, in the same command.
const MOVED_TO_DOING_COPY = "You're on it. Moved to Doing."

type Response = "on_it" | "needs_reassignment"

/**
 * I'm on it / Can't take this, for one slot the viewer may answer (the page
 * renders this only for a slot in task_capabilities' respondable_slot_ids).
 * Can't take this opens an inline form for an optional reason: Enter hands
 * the slot back, Escape cancels, and a reason the schema refuses shows its
 * message inline and sends nothing. Nothing changes on screen until the
 * database has the answer: the page re-renders from revalidation, and this
 * component then goes away, so focus moves first to the slot's row
 * (`rowId`, an element with `tabIndex={-1}`).
 *
 * `taskColumn` is the column the task is in as rendered: I'm on it on a To
 * Do task is confirmed with "Moved to Doing", as the command moves it.
 *
 * `slotLabel` (the slot's role) tells two sets of buttons apart for a
 * screen reader when the viewer holds two slots on one task.
 */
export function SlotResponse({
  slotId,
  slotLabel,
  rowId,
  taskColumn,
  assignerName,
  className,
}: {
  slotId: string
  slotLabel: string
  rowId: string
  taskColumn: TaskColumn
  /** Who created the task, named in the hand-back copy. */
  assignerName: string
  /** Overrides the root's `mt-3`, where a container supplies the spacing. */
  className?: string
}) {
  const taskMove = useTaskMove()
  const { isPending, run } = useCommand({
    errorMessage: taskErrorMessage,
    thrownCode: "tasks.save_failed",
  })
  const {
    open,
    reason,
    setReason,
    reasonError,
    checkReason,
    rootRef,
    reasonRef,
    triggerRef,
    panelId,
    openPanel,
    cancel,
  } = useHandBackPanel({ rowId, pending: isPending })

  function respond(response: Response) {
    // Can't take this sends the reason, so it is parsed first; I'm on it
    // sends none.
    if (response === "needs_reassignment" && (isPending || !checkReason())) {
      return
    }
    run(
      () =>
        respondToSlotAction({
          slotId,
          response,
          reason: response === "needs_reassignment" ? reason : null,
        }),
      {
        onSuccess: () => {
          document.getElementById(rowId)?.focus()
          // Send for review, once the refreshed task offers it.
          if (response === "on_it") taskMove?.focusSendWhenShown()
          toast.success(
            response === "on_it" && taskColumn === "to_do"
              ? MOVED_TO_DOING_COPY
              : response === "on_it"
                ? "You're on it."
                : handedBackCopy(assignerName)
          )
        },
      }
    )
  }

  return (
    <div ref={rootRef} className={cn("mt-3 flex flex-col gap-3", className)}>
      <div className="grid grid-cols-2 gap-3">
        <Button
          type="button"
          className={cn("min-h-11", PENDING_STYLE)}
          aria-disabled={isPending || undefined}
          onClick={() => respond("on_it")}
        >
          I&apos;m on it<span className="sr-only"> ({slotLabel})</span>
        </Button>
        <Button
          ref={triggerRef}
          type="button"
          variant="outline"
          className={cn("min-h-11", PENDING_STYLE)}
          aria-disabled={isPending || undefined}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={openPanel}
        >
          Can&apos;t take this<span className="sr-only"> ({slotLabel})</span>
        </Button>
      </div>

      {open && (
        <HandBackForm
          id={panelId}
          reason={reason}
          reasonError={reasonError}
          onReasonChange={setReason}
          onSubmit={() => respond("needs_reassignment")}
          onCancel={cancel}
          assignerName={assignerName}
          pending={isPending}
          reasonRef={reasonRef}
        />
      )}
    </div>
  )
}
