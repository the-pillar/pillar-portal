import "server-only"

import { PRODUCTION_ROLE_LABELS, type ProductionRole } from "@/features/members"
import { createClient } from "@/lib/supabase/server"

import type { MessengerDeliverables, MessengerSlot } from "../messenger"
import { FORMER_MEMBER, nameMap } from "./shared"
import { slotsOfTasks, viewerMayApprove } from "./task-slots"

/** One slot nobody has answered, on a task the viewer approves. */
export type NoReplySlot = {
  slotId: string
  taskId: string
  taskTitle: string
  /** UTC ISO timestamp; shown in PHT. */
  dueAt: string
  /**
   * When the slot started waiting: its `updated_at`, since an
   * awaiting_response slot is written only when it is created or reassigned.
   */
  waitingSince: string
  role: ProductionRole
  roleLabel: string
  /** From member_directory; "Former member" when they're no longer listed. */
  memberName: string
  referenceUrls: string[]
  deliverables: MessengerDeliverables[]
  /** The task's every slot as it stands, for the Messenger text. */
  taskSlots: (MessengerSlot & { id: string })[]
}

/**
 * The slots in awaiting_response on a task that isn't Done, kept for the
 * tasks whose task_capabilities can_manage (the approver flag) is true; which
 * those are is Postgres's answer alone (AD-4). Both filters go in the query;
 * RLS hides a deleted task. Longest wait first, then by slot id. With no
 * kept task, it stops before reading names. Throws on any query error.
 */
async function noReplySlots(): Promise<NoReplySlot[]> {
  const where = "getNoReplyForViewer"
  const supabase = await createClient()
  const tasksResult = await supabase
    .from("tasks")
    .select(
      "id, title, due_at, reference_urls, task_assignments!inner(id, role, member_id, updated_at)"
    )
    .eq("task_assignments.state", "awaiting_response")
    .neq("column", "done")
    .order("id")
  if (tasksResult.error) {
    throw new Error(`${where}: reading tasks failed`, {
      cause: tasksResult.error,
    })
  }
  const found = tasksResult.data ?? []
  if (found.length === 0) return []

  const capabilitiesResult = await supabase.rpc("task_capabilities", {
    ids: found.map((task) => task.id),
  })
  if (capabilitiesResult.error) {
    throw new Error(`${where}: reading task_capabilities failed`, {
      cause: capabilitiesResult.error,
    })
  }
  const manageable = new Set(
    (capabilitiesResult.data ?? [])
      .filter((row) => row.can_manage)
      .map((row) => row.task_id)
  )
  const tasks = found.filter((task) => manageable.has(task.id))
  if (tasks.length === 0) return []

  const membersResult = await supabase
    .from("member_directory")
    .select("id, name")
  if (membersResult.error) {
    throw new Error(`${where}: reading member_directory failed`, {
      cause: membersResult.error,
    })
  }
  const nameById = nameMap(membersResult.data ?? [])
  const taskInfo = await slotsOfTasks(
    supabase,
    where,
    tasks.map((task) => task.id)
  )

  return tasks
    .flatMap((task) =>
      task.task_assignments.map((slot) => ({
        slotId: slot.id,
        taskId: task.id,
        taskTitle: task.title,
        dueAt: task.due_at,
        waitingSince: slot.updated_at,
        role: slot.role,
        roleLabel: PRODUCTION_ROLE_LABELS[slot.role],
        memberName: nameById.get(slot.member_id) ?? FORMER_MEMBER,
        referenceUrls: task.reference_urls,
        deliverables: taskInfo.get(task.id)?.deliverables ?? [],
        taskSlots: (taskInfo.get(task.id)?.slots ?? []).map((own) => ({
          id: own.id,
          role: own.role,
          memberName: nameById.get(own.memberId) ?? null,
          state: own.state,
        })),
      }))
    )
    .sort(
      (a, b) =>
        Date.parse(a.waitingSince) - Date.parse(b.waitingSince) ||
        (a.slotId < b.slotId ? -1 : a.slotId > b.slotId ? 1 : 0)
    )
}

/**
 * Admin home's No reply yet card: the awaiting_response slots on live tasks
 * the viewer approves, longest wait first, with no age threshold. Only an
 * active editorial_admin gets rows; anyone else gets [] without a query. A
 * failed query throws.
 */
export async function getNoReplyForViewer(): Promise<NoReplySlot[]> {
  if (!(await viewerMayApprove())) return []
  return noReplySlots()
}
