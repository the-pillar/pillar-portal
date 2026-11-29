"use client"

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react"
import { Check, Copy, Share } from "lucide-react"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"

import { copyText, MESSENGER_COPIED, MESSENGER_HINT } from "../messenger"

const COPIED_FOR_MS = 2000

// Whether the browser can share never changes while the page is open.
const subscribeNever = () => () => {}

/**
 * Task detail's Copy for Messenger, with Share beside it where the browser
 * has the share sheet (shown after mount, so the server and first client
 * render agree). Where the clipboard is out of reach (some in-app browsers),
 * or a share fails for any reason but a cancel, the message appears in a
 * selected text box instead.
 */
export function CopyForMessenger({
  message,
  onCopied,
  label,
}: {
  message: string
  /**
   * Names the buttons when several share a page: Copy reads "Copy for
   * Messenger: <label>" and Share "Share: <label>".
   */
  label?: string
  /** Called after a copy that worked (Story 8.9 records it). */
  onCopied?: () => void | Promise<unknown>
}) {
  const [manual, setManual] = useState(false)
  const [failures, setFailures] = useState(0)
  // False on the server and the first client render, then true where the
  // browser has the share sheet.
  const canShare = useSyncExternalStore(
    subscribeNever,
    () => typeof navigator.share === "function",
    () => false
  )
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const button = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const boxId = useId()

  useEffect(() => () => clearTimeout(timer.current), [])

  useEffect(() => {
    if (failures === 0) return
    box.current?.focus()
    box.current?.select()
  }, [failures])

  function showManual() {
    setManual(true)
    setFailures((n) => n + 1)
  }

  function done() {
    // The box can hold focus; give it back to the button as it goes.
    if (manual) button.current?.focus()
    setManual(false)
    void Promise.resolve(onCopied?.()).catch(() => undefined)
  }

  async function copy() {
    if (await copyText(message)) {
      done()
      toast.success(MESSENGER_COPIED)
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), COPIED_FOR_MS)
    } else {
      showManual()
    }
  }

  // navigator.share runs synchronously in the tap: Safari refuses it once an
  // await has used up the user activation.
  function share() {
    let sharing: Promise<void>
    try {
      sharing = navigator.share({ text: message })
    } catch {
      showManual()
      return
    }
    sharing.then(done, (error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return
      showManual()
    })
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          ref={button}
          type="button"
          variant="outline"
          onClick={copy}
          aria-label={
            label === undefined ? undefined : `Copy for Messenger: ${label}`
          }
          className="min-h-11 px-3"
        >
          {copied ? (
            <Check aria-hidden className="size-4" />
          ) : (
            <Copy aria-hidden className="size-4" />
          )}
          {copied ? "Copied" : "Copy for Messenger"}
        </Button>
        {canShare && (
          <Button
            type="button"
            variant="outline"
            onClick={share}
            aria-label={label === undefined ? undefined : `Share: ${label}`}
            className="min-h-11 px-3"
          >
            <Share aria-hidden className="size-4" />
            Share
          </Button>
        )}
      </div>
      {manual && (
        <div className="flex flex-col gap-1">
          <label htmlFor={boxId} className="sr-only">
            Message to copy
          </label>
          <textarea
            ref={box}
            id={boxId}
            readOnly
            rows={3}
            value={message}
            className="w-full rounded-md border border-input bg-background p-2 text-sm"
          />
          <p className="text-sm text-muted-foreground">{MESSENGER_HINT}</p>
        </div>
      )}
    </div>
  )
}
