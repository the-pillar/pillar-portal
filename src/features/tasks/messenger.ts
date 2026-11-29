import { formatInPht } from "@/lib/time"

import type { PRODUCTION_ROLES } from "./schemas"
import { siteLabel } from "./site-label"
import type { SlotState } from "./status"

type ProductionRole = (typeof PRODUCTION_ROLES)[number]

const DUE_FORMAT = "EEE, MMM d, h:mm a"

export const MESSENGER_COPIED = "Copied — paste it in Messenger."
export const MESSENGER_HINT = "Copy this and paste it in Messenger."

export const MESSENGER_FORMER_MEMBER = "Former member"
const MESSENGER_NEEDS_SOMEONE = "needs someone"

/** A slot as it stands once the caller's action is done. */
export type MessengerSlot = {
  role: ProductionRole
  /** Null when the member is gone: reads "Former member". */
  memberName: string | null
  state: SlotState
}

export type MessengerTask = {
  id: string
  title: string
  /** One per slot, in slot order, as they stand after the caller's action. */
  slots: MessengerSlot[]
  /** UTC instant; shown in PHT. */
  dueAt: Date | string
  /** The saved reference links, in order; every caller passes them. */
  referenceUrls: string[]
  /**
   * The task's deliverable links per role (`deliverablesByRole`); every
   * caller passes them, `[]` when there are none or the task is new.
   */
  deliverables: MessengerDeliverables[]
}

export type MessengerDeliverables = { role: ProductionRole; urls: string[] }

/**
 * The deliverable links of a task grouped for the message: one entry per role
 * that has any, in the order the roles first appear in `slots`, a role's
 * slots merged (slot order, then the links' `seq` order, which `links` is
 * already in). No names.
 */
export function deliverablesByRole(
  slots: readonly { id: string; role: ProductionRole }[],
  links: readonly { slotId: string; url: string }[]
): MessengerDeliverables[] {
  const byRole = new Map<ProductionRole, string[]>()
  for (const slot of slots) {
    const urls = links
      .filter((link) => link.slotId === slot.id)
      .map((link) => link.url)
    if (urls.length === 0) continue
    byRole.set(slot.role, [...(byRole.get(slot.role) ?? []), ...urls])
  }
  return [...byRole].map(([role, urls]) => ({ role, urls }))
}

function roleNames(
  slots: readonly MessengerSlot[],
  roleLabels: Record<ProductionRole, string>
): string {
  const byRole = new Map<ProductionRole, string[]>()
  for (const slot of slots) {
    const name =
      slot.state === "needs_reassignment"
        ? MESSENGER_NEEDS_SOMEONE
        : (slot.memberName ?? MESSENGER_FORMER_MEMBER)
    const names = byRole.get(slot.role) ?? []
    if (!names.includes(name)) names.push(name)
    byRole.set(slot.role, names)
  }
  return [...byRole]
    .map(([role, names]) => `${roleLabels[role]}: ${names.join(", ")}`)
    .join(" / ")
}

function linkLines(urls: readonly string[]): string {
  return urls.map((url) => `• ${siteLabel(url)}: ${url}`).join("\n")
}

/**
 * The message pasted into Messenger. `siteUrl` is `NEXT_PUBLIC_SITE_URL`,
 * passed in so this module stays client-safe and never reads a request's Host.
 */
export function buildMessengerMessage(
  task: MessengerTask,
  siteUrl: string,
  roleLabels: Record<ProductionRole, string>
): string {
  const link = new URL(`/dashboard/tasks/${task.id}`, siteUrl).href
  const head = `📌 ${task.title} — ${roleNames(task.slots, roleLabels)} · due ${formatInPht(task.dueAt, DUE_FORMAT)}\n${link}`
  const blocks = [
    ...(task.referenceUrls.length > 0
      ? [`Reference\n${linkLines(task.referenceUrls)}`]
      : []),
    ...task.deliverables
      .filter((group) => group.urls.length > 0)
      .map((group) => `${roleLabels[group.role]}\n${linkLines(group.urls)}`),
  ]
  return blocks.length === 0 ? head : `${head}\n\n${blocks.join("\n\n")}`
}

// Lives in src/lib so the members slice can copy a link too.
export { copyText } from "@/lib/clipboard"
