"use client"

import { useId, useRef, useState } from "react"
import { toast } from "@/components/ui/toast"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { PENDING_STYLE } from "@/lib/pending-style"
import { useCommand } from "@/lib/use-command"
import {
  isInPopupOf,
  isOnPage,
  useFocusFallback,
} from "@/lib/use-focus-fallback"
import { cn } from "@/lib/utils"

import { approveMemberAction, declineMemberAction } from "../actions"
import { memberErrorMessage } from "../errors"
import type { PositionGroup } from "../position-groups"
import type { PendingMember } from "../queries"
import { MemberAvatar } from "./member-avatar"
import { MemberNameEditor } from "./member-name-editor"
import { PositionPicker, usePositionChoice } from "./position-picker"

type DialogKind = "look-alike" | "decline"

/**
 * One member awaiting approval on /admin/members (Story 2.2): their name,
 * email and first sign-in, **Pick positions to approve** and **Decline**.
 *
 * Pick positions to approve reveals the offered positions, one fieldset per
 * group. One checked position is primary by itself; with two or more, a
 * "Primary position" select lists the checked ones, and **Approve** stays
 * unavailable until one of them is chosen (again if the chosen one is
 * unchecked).
 * Until then Approve is `aria-disabled`, not `disabled`, so it stays
 * focusable and says why ("Pick a position and mark one primary to
 * approve."); pressing it focuses the Primary position select, or the first
 * position checkbox when fewer than two are checked. When the
 * member may be a second account of an active one (`lookAlikeName`, matched
 * on the server), Approve asks first; Decline always does. Both confirmations
 * are one AlertDialog.
 *
 * The commands run through useCommand: a refusal toasts its copy (the stale
 * line when another admin acted first) and re-reads the page. Nothing changes
 * on screen until the database has the answer; on success the row leaves the
 * list on revalidation, so focus moves first to `focusTargetId` (the
 * "Awaiting approval" heading) if it is still in this card, its popups or
 * on the page itself (an admin who has moved on to another card keeps their
 * place), and to the heading too whenever the card goes away with focus
 * inside.
 */
export function PendingMemberCard({
  member,
  positionGroups,
  focusTargetId,
}: {
  member: PendingMember
  positionGroups: readonly PositionGroup[]
  focusTargetId: string
}) {
  const { isPending, run } = useCommand({
    errorMessage: memberErrorMessage,
    thrownCode: "members.save_failed",
  })
  const [pickerOpen, setPickerOpen] = useState(false)
  const choice = usePositionChoice({ groups: positionGroups })
  const { checkedPositions, primary } = choice
  const [dialogKind, setDialogKind] = useState<DialogKind>("decline")
  const [dialogOpen, setDialogOpen] = useState(false)
  const rootRef = useRef<HTMLLIElement>(null)
  const approveRef = useRef<HTMLButtonElement>(null)
  const declineRef = useRef<HTMLButtonElement>(null)
  const id = useId()
  const pickerId = `${id}-picker`
  const approveHintId = `${id}-approve-hint`

  // However the card goes away (approved, declined, or gone in a re-read
  // after a refusal), focus inside it, or in one of its popups (the
  // confirmation dialog and the primary select's list, portaled outside it
  // and marked `data-popup-owner` with the card's id), moves to the heading
  // rather than falling to the page.
  useFocusFallback(rootRef, focusTargetId, id)

  // After a success, before revalidation takes the card away. Focus that has
  // moved on to another card or control stays where it is.
  function focusHeadingIfHere() {
    const active = document.activeElement
    if (
      isOnPage(active) ||
      (active !== null && rootRef.current?.contains(active)) ||
      isInPopupOf(active, id)
    ) {
      document.getElementById(focusTargetId)?.focus()
    }
  }

  function togglePicker() {
    if (isPending) return
    setPickerOpen((open) => !open)
  }

  function openDialog(kind: DialogKind) {
    setDialogKind(kind)
    setDialogOpen(true)
  }

  function requestApprove() {
    if (isPending) return
    if (primary === null) {
      // Approve says why it can't act: focus goes to what is missing.
      const target =
        checkedPositions.length >= 2
          ? `${id}-primary`
          : positionGroups[0]?.positions[0]
            ? `${id}-${positionGroups[0].positions[0].id}`
            : null
      if (target !== null) document.getElementById(target)?.focus()
      return
    }
    if (member.lookAlikeName !== null) {
      openDialog("look-alike")
      return
    }
    approve()
  }

  function approve() {
    if (primary === null) return
    const positions = checkedPositions.map((position) => position.id)
    run(
      () =>
        approveMemberAction({
          memberId: member.id,
          positions,
          primaryPosition: primary,
        }),
      {
        onSuccess: () => {
          focusHeadingIfHere()
          toast.success(`${member.name} approved.`)
        },
      }
    )
  }

  function requestDecline() {
    if (isPending) return
    openDialog("decline")
  }

  function decline() {
    run(() => declineMemberAction({ memberId: member.id }), {
      onSuccess: () => {
        focusHeadingIfHere()
        toast.success(`${member.name} declined.`)
      },
    })
  }

  const pending = isPending || undefined

  return (
    <li ref={rootRef} className="rounded-lg bg-card p-card-padding shadow-card">
      <div className="flex gap-3">
        <MemberAvatar id={member.id} name={member.name} />
        <div className="min-w-0 flex-1">
          <MemberNameEditor
            member={member}
            as="h3"
            nameClassName="font-semibold break-words"
          />
          <p className="text-sm break-all text-muted-foreground">
            {member.email}
          </p>
          <p className="text-sm text-muted-foreground">
            Signed in{" "}
            <time dateTime={member.signedInAt}>{member.signedInLabel}</time>
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-3">
        <Button
          type="button"
          variant="outline"
          className={cn("min-h-11", PENDING_STYLE)}
          aria-expanded={pickerOpen}
          aria-controls={pickerOpen ? pickerId : undefined}
          aria-disabled={pending}
          onClick={togglePicker}
        >
          Pick positions to approve
          <span className="sr-only">, {member.name}</span>
        </Button>
        <Button
          ref={declineRef}
          type="button"
          variant="outline"
          className={cn("min-h-11", PENDING_STYLE)}
          aria-disabled={pending}
          onClick={requestDecline}
        >
          Decline<span className="sr-only">, {member.name}</span>
        </Button>
      </div>

      {pickerOpen && (
        <div id={pickerId} className="mt-4 flex flex-col gap-4">
          <PositionPicker
            idPrefix={id}
            groups={positionGroups}
            choice={choice}
            isPending={isPending}
            popupOwner={id}
          />

          <Button
            ref={approveRef}
            type="button"
            className={cn("min-h-11 self-start", PENDING_STYLE)}
            aria-disabled={pending ?? (primary === null || undefined)}
            aria-describedby={primary === null ? approveHintId : undefined}
            onClick={requestApprove}
          >
            Approve<span className="sr-only">, {member.name}</span>
          </Button>
          {primary === null && (
            <p
              id={approveHintId}
              className="-mt-2 text-sm text-muted-foreground"
            >
              Pick a position and mark one primary to approve.
            </p>
          )}
        </div>
      )}

      <AlertDialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <AlertDialogContent
          data-popup-owner={id}
          onCloseAutoFocus={(event) => {
            // Radix returns focus to what had it before the dialog opened,
            // a tick after it closes. After a confirmed command that can be
            // later than the command's own success, which has already moved
            // focus to the heading, so focus goes back to the button only
            // if it has fallen to the page.
            event.preventDefault()
            if (isOnPage(document.activeElement)) {
              const trigger = dialogKind === "decline" ? declineRef : approveRef
              trigger.current?.focus()
            }
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {dialogKind === "decline"
                ? `Decline ${member.name}?`
                : `This may be a second account of ${member.lookAlikeName}.`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {dialogKind === "decline"
                ? "They'll see Access declined if they sign in again."
                : "Approve anyway?"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11"
              onClick={dialogKind === "decline" ? decline : approve}
            >
              {dialogKind === "decline" ? "Decline" : "Approve"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  )
}
