"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { PENDING_STYLE } from "@/lib/pending-style"
import { utcToPhtInput } from "@/lib/time"
import { useCommand } from "@/lib/use-command"
import { cn } from "@/lib/utils"

import { setReportWindowAction } from "../actions"
import { reportErrorMessage } from "../errors"

/**
 * The current term's collection window: two Philippine-time inputs, opened on
 * the stored times. set_report_window checks the order and the caller.
 */
export function ReportWindowForm({
  opensAt,
  closesAt,
}: {
  /** Stored instants, or null while the window is unset. */
  opensAt: string | null
  closesAt: string | null
}) {
  const [opens, setOpens] = useState(opensAt ? utcToPhtInput(opensAt) : "")
  const [closes, setCloses] = useState(closesAt ? utcToPhtInput(closesAt) : "")
  const { isPending, run } = useCommand({
    errorMessage: reportErrorMessage,
    thrownCode: "reports.save_failed",
  })

  return (
    <form
      className="mt-4 flex max-w-md flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        run(() => setReportWindowAction({ opensAt: opens, closesAt: closes }), {
          onSuccess: () => toast.success("Collection window saved."),
        })
      }}
    >
      <Field>
        <FieldLabel htmlFor="window-opens">Opens (PHT)</FieldLabel>
        <Input
          id="window-opens"
          type="datetime-local"
          required
          value={opens}
          onChange={(event) => setOpens(event.target.value)}
          className="min-h-11"
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="window-closes">Closes (PHT)</FieldLabel>
        <Input
          id="window-closes"
          type="datetime-local"
          required
          value={closes}
          onChange={(event) => setCloses(event.target.value)}
          className="min-h-11"
        />
      </Field>
      <Button
        type="submit"
        className={cn("min-h-11 self-start", PENDING_STYLE)}
        aria-disabled={isPending || undefined}
      >
        Save window
      </Button>
    </form>
  )
}
