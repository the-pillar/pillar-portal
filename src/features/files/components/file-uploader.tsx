"use client"

import { type ReactNode, useId, useRef, useState } from "react"
import { useRouter } from "next/navigation"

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
import { cn } from "@/lib/utils"

import { startUploadAction } from "../actions"
import {
  type FileErrorCode,
  fileErrorMessage,
  tooBigMessage,
  UPLOAD_STOPPED_COPY,
  wrongTypeMessage,
} from "../errors"
import { EXTENSION_TYPES, extensionOf, MAX_UPLOAD_BYTES } from "../limits"
import { putFile } from "../put-file"

export type UploadResult = { ok: true } | { ok: false; code: FileErrorCode }

type Phase =
  | { kind: "idle" }
  | { kind: "uploading"; percent: number }
  | { kind: "checking" }

function sizeLabel(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * The one uploader (AD-10, EXPERIENCE.md › Report uploader): a dropzone from
 * `md` up and a full-width Choose file button below it. A pick is checked for
 * type and size before any request, then uploads straight to Storage with a
 * progress bar; `finalize` (the owning slice's Server Action) validates and
 * records it. A failure shows an inline message, and the page re-reads on
 * success.
 */
export function FileUploader({
  purpose,
  finalize,
  targetId,
  label = "Choose file",
  variant = "dropzone",
  confirm,
  beside,
}: {
  purpose: "report"
  finalize: (uploadId: string) => Promise<UploadResult>
  /** The report a replace is for; absent for a first upload. */
  targetId?: string
  /** The picker button's name. */
  label?: string
  /** `dropzone` is the full uploader; `button` is the button, its progress
   *  and its errors only (a replace). */
  variant?: "dropzone" | "button"
  /** Asks first: the dialog's words and the action's name. Cancel does
   *  nothing; the action opens the picker. */
  confirm?: { title: string; body: string; action: string }
  /** Shown on the button's row, before the hints (`button` variant only). */
  beside?: ReactNode
}) {
  const router = useRouter()
  const inputId = useId()
  const [confirming, setConfirming] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const [phase, setPhase] = useState<Phase>({ kind: "idle" })
  const [picked, setPicked] = useState<{ name: string; size: number } | null>(
    null
  )
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const busy = phase.kind !== "idle"

  async function upload(file: File) {
    setError(null)
    const extension = extensionOf(file.name)
    const type = EXTENSION_TYPES[extension]
    if (!type) {
      setPicked(null)
      setError(wrongTypeMessage(extension))
      return
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setPicked(null)
      setError(tooBigMessage(file.size))
      return
    }
    if (file.size === 0) {
      setPicked(null)
      setError(fileErrorMessage("files.not_document"))
      return
    }

    setPicked({ name: file.name, size: file.size })
    setPhase({ kind: "uploading", percent: 0 })
    try {
      const started = await startUploadAction({
        purpose,
        fileName: file.name,
        size: file.size,
        type,
        ...(targetId ? { targetId } : {}),
      })
      if (!started.ok) {
        setError(fileErrorMessage(started.code))
        return
      }

      const outcome = await putFile(
        started.data.signedUrl,
        file,
        type,
        (percent) => setPhase({ kind: "uploading", percent })
      )
      if (outcome === "stopped") {
        setError(UPLOAD_STOPPED_COPY)
        return
      }
      if (outcome === "failed") {
        setError(fileErrorMessage("files.upload_failed"))
        return
      }

      setPhase({ kind: "checking" })
      const finalized = await finalize(started.data.uploadId)
      if (!finalized.ok) {
        setError(fileErrorMessage(finalized.code))
        return
      }
      router.refresh()
    } catch {
      setError(fileErrorMessage("files.upload_failed"))
    } finally {
      setPhase({ kind: "idle" })
      if (input.current) input.current.value = ""
    }
  }

  function pick(files: FileList | null) {
    const file = files?.[0]
    // Clear the input now, so picking the same file again after a refusal
    // fires another change.
    if (input.current) input.current.value = ""
    if (file && !busy) void upload(file)
  }

  const button = (
    <Button
      type="button"
      className={cn("min-h-11", variant === "dropzone" && "w-full md:w-auto")}
      aria-disabled={busy || undefined}
      onClick={() => {
        if (busy) return
        if (confirm) setConfirming(true)
        else input.current?.click()
      }}
    >
      {label}
    </Button>
  )

  const hiddenInput = (
    <input
      ref={input}
      id={inputId}
      type="file"
      className="sr-only"
      accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      onChange={(event) => pick(event.target.files)}
      tabIndex={-1}
      aria-hidden="true"
    />
  )

  const progress = (
    <>
      {phase.kind === "uploading" ? (
        <div className="w-full max-w-md">
          <div
            role="progressbar"
            aria-label="Upload progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={phase.percent}
            className="h-2 w-full overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full bg-navy transition-[width]"
              style={{ width: `${phase.percent}%` }}
            />
          </div>
          <p className="mt-1 text-sm">Uploading… {phase.percent}%</p>
        </div>
      ) : null}
      {phase.kind === "checking" ? (
        <p role="status" className="text-sm">
          Checking your file…
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm font-semibold text-destructive">
          {error}
        </p>
      ) : null}
    </>
  )

  const dialog = confirm ? (
    <AlertDialog open={confirming} onOpenChange={setConfirming}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{confirm.title}</AlertDialogTitle>
          <AlertDialogDescription>{confirm.body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => input.current?.click()}>
            {confirm.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  ) : null

  if (variant === "button") {
    return (
      <div className="flex flex-col items-start gap-2">
        {hiddenInput}
        <div className="flex flex-wrap items-start gap-3">
          {button}
          {beside}
        </div>
        <p className="text-sm text-muted-foreground">
          PDF or Word · up to 10 MB
        </p>
        <p className="text-sm text-muted-foreground md:hidden">
          Saved in Google Drive? Tap {label} → Browse → Drive.
        </p>
        {picked && busy ? (
          <p className="text-sm font-semibold break-all">
            {picked.name} · {sizeLabel(picked.size)}
          </p>
        ) : null}
        {progress}
        {dialog}
      </div>
    )
  }

  return (
    <div
      className={cn(
        "flex flex-col gap-3 md:items-center md:rounded-lg md:border-2 md:border-dashed md:border-border md:p-8",
        dragging && "md:border-navy md:bg-muted"
      )}
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        pick(event.dataTransfer.files)
      }}
    >
      <p className="hidden text-base md:block">Drop your file here, or</p>
      {hiddenInput}
      {button}
      <p className="text-sm text-muted-foreground">PDF or Word · up to 10 MB</p>
      <p className="text-sm text-muted-foreground md:hidden">
        Saved in Google Drive? Tap {label} → Browse → Drive.
      </p>

      {picked ? (
        <p className="text-sm font-semibold break-all">
          {picked.name} · {sizeLabel(picked.size)}
        </p>
      ) : null}
      {progress}
      {dialog}
    </div>
  )
}
