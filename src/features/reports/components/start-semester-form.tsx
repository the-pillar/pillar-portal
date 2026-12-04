"use client"

import { useState } from "react"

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
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { PENDING_STYLE } from "@/lib/pending-style"
import { useCommand } from "@/lib/use-command"
import { cn } from "@/lib/utils"

import { createTermAction } from "../actions"
import { reportErrorMessage } from "../errors"
import {
  nextTerm,
  SEMESTERS,
  semesterLabel,
  termLabel,
  type Semester,
  type TermKey,
} from "../terms"

/**
 * Starts a semester: the school year and the semester, confirmed first
 * because it replaces the current one. Prefilled with the semester after
 * `current`. create_term decides whether it may happen.
 */
export function StartSemesterForm({ current }: { current: TermKey | null }) {
  const suggestion = nextTerm(current)
  const [year, setYear] = useState(suggestion?.academicYear ?? "")
  const [semester, setSemester] = useState<Semester>(
    suggestion?.semester ?? "1st_sem"
  )
  const [dialogOpen, setDialogOpen] = useState(false)
  const { isPending, run } = useCommand({
    errorMessage: reportErrorMessage,
    thrownCode: "reports.save_failed",
  })

  const term = { academicYear: year.trim(), semester }

  function start() {
    run(() => createTermAction(term), {
      onSuccess: () => toast.success(`${termLabel(term)} started.`),
    })
  }

  return (
    <form
      className="mt-4 flex max-w-md flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (!isPending) setDialogOpen(true)
      }}
    >
      <Field>
        <FieldLabel htmlFor="term-year">School year</FieldLabel>
        <Input
          id="term-year"
          required
          value={year}
          onChange={(event) => setYear(event.target.value)}
          placeholder="2026-2027"
          autoComplete="off"
          className="min-h-11"
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="term-semester">Semester</FieldLabel>
        <select
          id="term-semester"
          value={semester}
          onChange={(event) => setSemester(event.target.value as Semester)}
          className="min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:text-sm"
        >
          {SEMESTERS.map((value) => (
            <option key={value} value={value}>
              {semesterLabel(value)}
            </option>
          ))}
        </select>
      </Field>
      <Button
        type="submit"
        className={cn("min-h-11 self-start", PENDING_STYLE)}
        aria-disabled={isPending || undefined}
      >
        Start new semester
      </Button>
      <AlertDialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start {termLabel(term)}?</AlertDialogTitle>
            <AlertDialogDescription>
              It becomes the current semester. Uploads stay closed until you set
              its collection window.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction className="min-h-11" onClick={start}>
              Start semester
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  )
}
