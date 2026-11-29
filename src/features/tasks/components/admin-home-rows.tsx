"use client"

import Link from "next/link"

import { CopyForMessenger } from "./copy-for-messenger"
import { useLiveQueue } from "./use-live-queue"

/** One row of an Admin home list card, its text already built. */
export type AdminHomeListRow = {
  id: string
  text: string
  /** Shown under the row as "Reason: <reason>" when given. */
  reason: string | null
  /** Makes the row's text a link to this path. */
  href?: string
  /** The task's title, for "<title> left the queue." */
  title?: string
  /** The row's Copy for Messenger text, when it has one. */
  message?: string
  /** Names its Copy for Messenger: the task's title. */
  copyLabel?: string
}

const rowId = (cardId: string, id: string) => `admin-home-${cardId}-row-${id}`

/**
 * The rows of an Admin home list card (Story 8.22). They stay in the order
 * they first rendered while the page refreshes, with focus kept when
 * someone else's change takes a row away (useLiveQueue). `headingId` is the
 * card's heading, the last resort for focus.
 */
export function AdminHomeRows({
  cardId,
  headingId,
  rows,
  limit,
  onCopied,
}: {
  cardId: string
  headingId: string
  rows: readonly AdminHomeListRow[]
  /** Shows only this many rows, after ordering. */
  limit?: number
  /** Called after a Copy for Messenger that worked. */
  onCopied?: () => void | Promise<unknown>
}) {
  const queue = useLiveQueue({
    items: rows,
    getId: (row) => row.id,
    getTitle: (row) => row.title ?? row.text,
    rowId: (row) => rowId(cardId, row.id),
    headingId,
  })

  return (
    <>
      <p role="status" className="sr-only">
        {queue.status}
      </p>
      <ul className="mt-2 flex flex-col gap-2 text-sm">
        {queue.items.slice(0, limit).map((row) => (
          <li
            key={row.id}
            id={rowId(cardId, row.id)}
            tabIndex={-1}
            className="rounded-sm break-words outline-offset-2 focus-visible:outline-2"
          >
            {row.href === undefined ? (
              <p>{row.text}</p>
            ) : (
              <p>
                <Link
                  href={row.href}
                  className="inline-flex min-h-11 items-center rounded-sm underline underline-offset-4 hover:no-underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                >
                  {row.text}
                </Link>
              </p>
            )}
            {row.reason !== null && (
              <p className="text-muted-foreground">Reason: {row.reason}</p>
            )}
            {row.message !== undefined && (
              <div className="mt-1">
                <CopyForMessenger
                  message={row.message}
                  label={row.copyLabel}
                  onCopied={onCopied}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}
