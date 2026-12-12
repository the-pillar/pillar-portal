"use client"

import { useEffect, useId, useRef, useState } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { Loader2, X } from "lucide-react"

import { StatusBadge } from "@/components/status-badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Label } from "@/components/ui/label"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { PENDING_STYLE } from "@/lib/pending-style"
import { useCommand } from "@/lib/use-command"
import { cn } from "@/lib/utils"

import { acceptReportAction, sendBackReportAction } from "../actions"
import { reviewErrorMessage, type ReportErrorCode } from "../errors"
import { REPORT_BADGE } from "../report-status"
import type { ReportRow } from "../report-table"
import {
  CHECKLIST_ITEMS,
  missingLine,
  nextNote,
  type ChecklistId,
} from "../review-checklist"
import { REVIEW_NOTE_MAX } from "../schemas"
import {
  closeReview,
  closeReviewIf,
  noteReviewLeft,
  requestedReview,
} from "../review-url"
import { dayAndTime } from "../report-window"
import { ReviewFileButton } from "./review-file-button"

const FORM_ID = "review-form"

/** What the drawer keeps from the row it opened on. */
type Session = { n: number; row: ReportRow }

/**
 * The review drawer (Story 6.5, EXPERIENCE.md › Review checklist): opens
 * from the URL (`review=<report id>`), which every Review button only sets,
 * so Back closes it with the filters unchanged and a reload reopens it on the
 * current file. It keeps the row, and so the file version, it opened with: a
 * background refresh never updates it, so a replaced file is always refused by
 * the database. Offers Accept and Send back as the row's capabilities say. A
 * refused command leaves it open with the ticks and the note. The layout
 * follows the New task sheet: below `md` full height, from `md` a 480px panel
 * from the right, with a sticky footer. Focus starts inside it and returns to
 * the row's Review, or the page's h1.
 */
export function ReviewDrawer({
  rows,
  termText,
}: {
  rows: readonly ReportRow[]
  termText: string
}) {
  const params = useSearchParams()
  const pathname = usePathname()
  const requested = requestedReview(params)

  const [open, setOpen] = useState(false)
  const [session, setSession] = useState<Session | null>(null)
  const [pending, setPending] = useState(false)
  const opener = useRef<HTMLElement | null>(null)
  const returnedTo = useRef<HTMLElement | null>(null)

  // The URL asks for a report: the drawer opens on a fresh checklist and
  // pins that row. An id that isn't a reviewable row on this page opens
  // nothing.
  const asked =
    requested === null
      ? undefined
      : rows.find(
          (row) =>
            row.reportId === requested && (row.canAccept || row.canSendBack)
        )
  if (asked && (!open || session?.row.reportId !== requested)) {
    setOpen(true)
    setSession((previous) => ({ n: (previous?.n ?? 0) + 1, row: asked }))
  } else if (open && requested === null) {
    setOpen(false)
  }

  // The entry went away (Back, Forward, a link): nothing of ours to pop.
  useEffect(() => {
    if (requested === null) noteReviewLeft()
  }, [requested, pathname])

  // A decision closes the drawer before its refresh takes the row's Review
  // away, which would leave focus nowhere: the page's h1 takes it then.
  useEffect(() => {
    if (!returnedTo.current || returnedTo.current.isConnected) return
    returnedTo.current = null
    if (document.activeElement === document.body) focusHeading()
  }, [rows])

  function requestClose() {
    if (pending) return
    closeReview()
  }

  function returnFocus(event: Event) {
    const id = session?.row.reportId
    let target = opener.current
    if (!target || !target.isConnected || target === document.body) {
      target =
        Array.from(
          document.querySelectorAll<HTMLElement>(`[data-review-for="${id}"]`)
        ).find((el) => el.offsetParent !== null) ?? null
    }
    if (target) {
      event.preventDefault()
      target.focus()
      returnedTo.current = target
      return
    }
    if (focusHeading()) event.preventDefault()
  }

  const row = session?.row
  const badge = row ? REPORT_BADGE[row.status] : null

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose()
      }}
    >
      <SheetContent
        side="bottom"
        showCloseButton={false}
        data-slot="review-drawer"
        onOpenAutoFocus={(event) => {
          opener.current =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null
          event.preventDefault()
          document
            .querySelector<HTMLElement>(
              '[data-slot="review-drawer"] [role="checkbox"]'
            )
            ?.focus()
        }}
        onCloseAutoFocus={returnFocus}
        onInteractOutside={(event) => {
          // A toast (a refusal, say) is outside the drawer but not a tap away.
          const target = event.target
          if (
            target instanceof Element &&
            target.closest("[data-sonner-toast], [data-sonner-toaster]")
          ) {
            event.preventDefault()
          }
        }}
        // Below 480px of viewport height every sticky bar flows in place
        // instead (DESIGN.md › Sticky budget), so the whole drawer scrolls.
        className="inset-0! h-dvh! w-auto! max-w-none! gap-0 rounded-t-xl p-0 md:left-auto! md:w-120! md:rounded-none [@media(max-height:479px)]:overflow-y-auto"
      >
        <div className="shrink-0 border-b border-border bg-card">
          <div className="flex items-start justify-between gap-2 px-4 py-1">
            <div className="min-w-0 py-2">
              <SheetTitle className="text-heading-sm font-bold break-words">
                {row?.name ?? "Review report"}
              </SheetTitle>
              <SheetDescription className="text-sm text-muted-foreground">
                {termText}
              </SheetDescription>
            </div>
            <SheetClose asChild>
              <Button
                type="button"
                variant="ghost"
                aria-label="Close review"
                className="size-11 shrink-0"
              >
                <X aria-hidden="true" />
              </Button>
            </SheetClose>
          </div>
          {row && badge ? (
            <div className="flex flex-col gap-2 px-4 pb-3">
              <div className="flex items-center gap-2">
                <StatusBadge family={badge.family} label={badge.label} />
                {row.uploadedAt ? (
                  <span className="text-sm text-muted-foreground">
                    {dayAndTime(row.uploadedAt)}
                  </span>
                ) : null}
              </div>
              {row.reportId && row.fileName ? (
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 truncate text-sm" title={row.fileName}>
                    {row.fileName}
                  </p>
                  <div className="shrink-0">
                    <ReviewFileButton
                      reportId={row.reportId}
                      download={row.fileMime !== "application/pdf"}
                      fileName={row.fileName}
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        {session ? (
          <ReviewPanel
            key={session.n}
            row={session.row}
            live={rows.find((r) => r.reportId === session.row.reportId)}
            onPendingChange={setPending}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  )
}

/** Focuses the page's h1; false when there is none. */
function focusHeading(): boolean {
  const heading = document.querySelector<HTMLElement>("h1")
  if (!heading) return false
  if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1
  heading.focus()
  return true
}

/** The checklist, the note and the footer; its state lasts one opening. */
function ReviewPanel({
  row,
  live,
  onPendingChange,
}: {
  /** The row the drawer opened on: its file version is the one sent. */
  row: ReportRow
  /** The row as the page has it now; undefined once it left the page. */
  live: ReportRow | undefined
  onPendingChange: (pending: boolean) => void
}) {
  const { isPending, run } = useCommand<ReportErrorCode>({
    errorMessage: reviewErrorMessage,
    thrownCode: "reports.save_failed",
  })
  const [ticked, setTicked] = useState<ReadonlySet<ChecklistId>>(new Set())
  const [line, setLine] = useState(() => missingLine(new Set()))
  const [note, setNote] = useState(line)
  const [noteError, setNoteError] = useState<string | null>(null)
  const [running, setRunning] = useState<"accept" | "send_back" | null>(null)
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const id = useId()
  const noteId = `${id}-note`
  const noteErrorId = `${id}-note-error`

  useEffect(() => {
    onPendingChange(isPending)
  }, [isPending, onPendingChange])

  const reportId = row.reportId
  const fileVersion = row.fileVersion
  if (reportId === null || fileVersion === null) return null

  const allTicked = ticked.size === CHECKLIST_ITEMS.length
  const inert = isPending || undefined
  // The buttons stay as opened; the database's current word on them only
  // makes them inert.
  const acceptInert = isPending || !live?.canAccept || undefined
  const sendBackInert = isPending || !live?.canSendBack || undefined

  function toggle(item: ChecklistId, checked: boolean) {
    const next = new Set(ticked)
    if (checked) next.add(item)
    else next.delete(item)
    const nextLine = missingLine(next)
    setTicked(next)
    setLine(nextLine)
    setNote((current) => nextNote(current, line, nextLine))
    setNoteError(null)
  }

  function accept() {
    if (acceptInert || reportId === null || fileVersion === null) return
    setRunning("accept")
    run(() => acceptReportAction({ reportId, fileVersion }), {
      onSuccess: () => {
        toast.success("Report accepted.")
        closeReviewIf(reportId)
      },
    })
  }

  function sendBack() {
    if (sendBackInert || reportId === null || fileVersion === null) return
    if (note.trim() === "") {
      setNoteError(reviewErrorMessage("reports.invalid_note"))
      noteRef.current?.focus()
      return
    }
    setRunning("send_back")
    run(() => sendBackReportAction({ reportId, fileVersion, note }), {
      onSuccess: () => {
        toast.success("Report sent back.")
        closeReviewIf(reportId)
      },
    })
  }

  return (
    <>
      <form
        id={FORM_ID}
        noValidate
        onSubmit={(event) => event.preventDefault()}
        className="min-h-0 flex-1 scroll-py-4 overflow-y-auto px-4 py-4 [@media(max-height:479px)]:flex-none [@media(max-height:479px)]:overflow-visible"
      >
        <fieldset className="mb-5 flex flex-col gap-1">
          <legend className="mb-2 text-sm font-semibold">
            Review checklist
          </legend>
          {CHECKLIST_ITEMS.map((item) => {
            const inputId = `${id}-${item.id}`
            return (
              <div key={item.id} className="flex items-start gap-3 py-2">
                <Checkbox
                  id={inputId}
                  checked={ticked.has(item.id)}
                  aria-disabled={inert}
                  onCheckedChange={(checked) => {
                    if (!isPending) toggle(item.id, checked === true)
                  }}
                />
                <Label htmlFor={inputId} className="text-sm leading-snug">
                  <span>
                    {item.reviewer}
                    {item.id === "position" && row.positions ? (
                      <span className="block text-muted-foreground">
                        On record: {row.positions}
                      </span>
                    ) : null}
                  </span>
                </Label>
              </div>
            )
          })}
        </fieldset>
        <Field data-invalid={noteError !== null || undefined}>
          <FieldLabel htmlFor={noteId}>Note to the member</FieldLabel>
          <Textarea
            ref={noteRef}
            id={noteId}
            value={note}
            maxLength={REVIEW_NOTE_MAX}
            aria-invalid={noteError !== null}
            aria-describedby={noteError !== null ? noteErrorId : undefined}
            aria-disabled={inert}
            readOnly={isPending}
            className={cn("min-h-28", PENDING_STYLE)}
            onChange={(event) => {
              setNote(event.target.value)
              setNoteError(null)
            }}
          />
          {noteError !== null && (
            <FieldError id={noteErrorId}>{noteError}</FieldError>
          )}
        </Field>
      </form>
      <div className="flex shrink-0 gap-3 border-t border-border bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {row.canSendBack ? (
          <Button
            type="button"
            variant="outline"
            aria-disabled={sendBackInert}
            onClick={sendBack}
            className={cn("h-11 flex-1 text-base", PENDING_STYLE)}
          >
            {isPending && running === "send_back" && (
              <Loader2 aria-hidden="true" className="animate-spin" />
            )}
            Send back
          </Button>
        ) : null}
        {row.canAccept ? (
          <Button
            type="button"
            aria-disabled={acceptInert}
            onClick={accept}
            className={cn("h-11 flex-1 text-base", PENDING_STYLE)}
          >
            {isPending && running === "accept" && (
              <Loader2 aria-hidden="true" className="animate-spin" />
            )}
            {allTicked ? "Accept" : "Accept anyway"}
          </Button>
        ) : null}
      </div>
    </>
  )
}
