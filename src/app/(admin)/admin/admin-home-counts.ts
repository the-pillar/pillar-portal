import {
  countPendingApprovalsForViewer,
  PRODUCTION_ROLE_LABELS,
} from "@/features/members"
import {
  buildMessengerMessage,
  countReviewQueueForViewer,
  getHandedBackForViewer,
  getNoReplyForViewer,
  taskHref,
} from "@/features/tasks"
import { countReportsToReviewForViewer } from "@/features/reports"
import { clientEnv } from "@/lib/env.client"
import { phtDayKey } from "@/lib/time"

import type { AdminHomeCard, AdminHomeRow } from "./admin-home"

type AdminHomeCardSource = Pick<
  AdminHomeCard,
  "id" | "label" | "href" | "family"
>

/**
 * One Admin home card's source, read for the viewer on each request. A link
 * card reads its `count`; a list card reads its `rows`, counts them, and
 * ends in a link labelled `linkLabel`.
 */
export type AdminHomeCount =
  | (AdminHomeCardSource & { count: () => Promise<number> })
  | (AdminHomeCardSource & {
      /** Ends the card in a link to `href`; without it every row shows and no link. */
      linkLabel?: string
      rows: () => Promise<AdminHomeRow[]>
    })

/**
 * The Needs reassignment card's rows, from one getHandedBackForViewer()
 * read: "<task title> · <role> · <previous assignee>", and the reason when
 * given.
 */
async function handedBackRows(): Promise<AdminHomeRow[]> {
  const slots = await getHandedBackForViewer()
  return slots.map((slot) => ({
    id: slot.slotId,
    text: `${slot.taskTitle} · ${slot.roleLabel} · ${slot.memberName}`,
    reason: slot.reason,
    title: slot.taskTitle,
  }))
}

const DAY_MS = 86_400_000

/**
 * How long a slot has waited, in PHT calendar days: "today", "1 day",
 * "<n> days".
 */
export function waitingAge(since: string, now: Date): string {
  const days = Math.round(
    (Date.parse(phtDayKey(now)) - Date.parse(phtDayKey(since))) / DAY_MS
  )
  if (days <= 0) return "today"
  return days === 1 ? "1 day" : `${days} days`
}

/**
 * The No reply yet card's rows, from one getNoReplyForViewer() read:
 * "<member> · <role> · <task title> · <age>", linked to the task, with the
 * task's Messenger message as it stands.
 */
async function noReplyRows(): Promise<AdminHomeRow[]> {
  const slots = await getNoReplyForViewer()
  const now = new Date()
  return slots.map((slot) => ({
    id: slot.slotId,
    text: `${slot.memberName} · ${slot.roleLabel} · ${slot.taskTitle} · ${waitingAge(slot.waitingSince, now)}`,
    reason: null,
    title: slot.taskTitle,
    href: taskHref(slot.taskId, "/admin"),
    message: buildMessengerMessage(
      {
        id: slot.taskId,
        title: slot.taskTitle,
        slots: slot.taskSlots.map((own) => ({
          role: own.role,
          memberName: own.memberName,
          state: own.state,
        })),
        dueAt: slot.dueAt,
        referenceUrls: slot.referenceUrls,
        deliverables: slot.deliverables,
      },
      clientEnv.NEXT_PUBLIC_SITE_URL,
      PRODUCTION_ROLE_LABELS
    ),
    copyLabel: slot.taskTitle,
  }))
}

/**
 * Admin home's cards, in display order. Each reader is a slice's
 * `count<Thing>ForViewer()` or `get<Thing>ForViewer()` from its index.ts. It
 * returns 0 or no rows, without a query, for anyone but an active
 * editorial_admin; for them, Postgres decides the rest (RLS and
 * task_capabilities, AD-4). It throws when its query fails. A story adding a
 * card adds one entry where it shows; no other entry changes.
 */
export const ADMIN_HOME_COUNTS: readonly AdminHomeCount[] = [
  {
    id: "pending-approvals",
    label: "Awaiting approval",
    href: "/admin/members",
    family: "progress",
    count: countPendingApprovalsForViewer,
  },
  {
    id: "handed-back",
    label: "Needs reassignment",
    href: "/admin/tasks",
    family: "attention",
    linkLabel: "Reassign in Tasks",
    rows: handedBackRows,
  },
  {
    id: "review-queue",
    label: "Waiting for your review",
    href: "/admin/tasks",
    family: "progress",
    count: countReviewQueueForViewer,
  },
  {
    id: "reports-to-review",
    label: "Reports to review",
    href: "/admin/reports?status=submitted",
    family: "progress",
    count: countReportsToReviewForViewer,
  },
  {
    id: "no-reply",
    label: "No reply yet",
    href: "/admin/tasks",
    family: "neutral",
    rows: noReplyRows,
  },
]
