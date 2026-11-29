import "server-only"

import { getCurrentMember, type ProductionRole } from "@/features/members"
import type { createClient } from "@/lib/supabase/server"

import { deliverablesByRole, type MessengerDeliverables } from "../messenger"
import type { SlotState } from "../status"
import { getDeliverableLinks } from "./deliverable-links"

type ServerClient = Awaited<ReturnType<typeof createClient>>

export type TaskSlotRow = {
  id: string
  role: ProductionRole
  memberId: string
  state: SlotState
}

/**
 * Each kept task's every slot and its deliverable links by role. The callers'
 * own reads (handed-back, no-reply) embed only the slots in one state, so all
 * the slots of the kept tasks are read afterwards (slot order: created_at,
 * then id), for the Messenger text's names. Throws on any query error.
 */
export async function slotsOfTasks(
  supabase: ServerClient,
  where: string,
  taskIds: string[]
): Promise<
  Map<string, { slots: TaskSlotRow[]; deliverables: MessengerDeliverables[] }>
> {
  const links = await getDeliverableLinks(taskIds)
  const byTask = new Map<
    string,
    { slots: TaskSlotRow[]; deliverables: MessengerDeliverables[] }
  >()

  const slotsResult = await supabase
    .from("task_assignments")
    .select("id, task_id, role, member_id, state")
    .in("task_id", taskIds)
    .order("created_at")
    .order("id")
  if (slotsResult.error) {
    throw new Error(`${where}: reading task_assignments failed`, {
      cause: slotsResult.error,
    })
  }
  const slots = slotsResult.data ?? []
  for (const taskId of taskIds) {
    const own = slots.filter((slot) => slot.task_id === taskId)
    byTask.set(taskId, {
      slots: own.map((slot) => ({
        id: slot.id,
        role: slot.role,
        memberId: slot.member_id,
        state: slot.state,
      })),
      deliverables: deliverablesByRole(
        own,
        links.filter((link) => link.taskId === taskId)
      ),
    })
  }
  return byTask
}

/**
 * Only an active editorial_admin can be an approver; anyone else, signed out
 * included, needs no query.
 */
export async function viewerMayApprove() {
  const member = await getCurrentMember()
  return member?.state === "active" && member.role === "editorial_admin"
}
