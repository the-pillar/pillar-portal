import "server-only"

import { cache } from "react"

import {
  initialsOf,
  PRODUCTION_ROLE_LABELS,
  type ProductionRole,
} from "@/features/members"
import { createClient } from "@/lib/supabase/server"

import type { SlotState, TaskColumn } from "../status"
import { getDeliverableLinks } from "./deliverable-links"
import {
  ASSIGNER_FALLBACK,
  FORMER_MEMBER,
  nameMap,
  taskIdSchema,
} from "./shared"

/** One deliverable link on a slot, oldest first. */
export type TaskDetailLink = {
  id: string
  url: string
  /**
   * "added by <name>": null when the slot's own member added it, else the
   * adder's name ("Former member" when they've left).
   */
  addedByName: string | null
}

export type TaskDetailSlot = {
  id: string
  role: ProductionRole
  memberId: string
  /** From member_directory; "Former member" when they're no longer listed. */
  memberName: string
  /** Up to two initials of `memberName`, for the slot's avatar. */
  initials: string
  state: SlotState
  /**
   * The hand-back reason, only when RLS lets the caller read it (the slot's
   * assignee or the task's approver) and the slot has one.
   */
  reason: string | null
  /**
   * The slot's version, `updated_at` exactly as PostgREST returned it, which
   * the reassign picker passes back (AD-21). Never parsed: a `Date` would
   * drop its microseconds.
   */
  updatedAt: string
  /** The slot's deliverable links, in the order they were added. */
  links: TaskDetailLink[]
}

/** The approver's note on a sent-back task, until its next column move. */
export type TaskRevisionNote = {
  text: string
  /** From member_directory; "Former member" when they're no longer listed. */
  byName: string
  /** UTC ISO timestamp; shown in PHT. */
  at: string
}

export type TaskDetail = {
  id: string
  title: string
  description: string | null
  /** The owning content section's or desk's name. */
  ownerName: string
  /** Its id, which colors the owner label (`data-owner`). */
  ownerId: string
  /** UTC ISO timestamp; shown in PHT. */
  dueAt: string
  referenceUrls: string[]
  /** When it was marked done (UTC ISO), null while it isn't Done. */
  doneAt: string | null
  column: TaskColumn
  /** Present while the task stands sent back; its status reads "Sent back". */
  revisionNote: TaskRevisionNote | null
  /**
   * The task's creator's name from member_directory, which the hand-back
   * copy names; "the Editorial Board" when there is none (null, deactivated
   * or erased).
   */
  assignerName: string
  /** Slots in the order they were created. */
  slots: TaskDetailSlot[]
  /**
   * What this caller may do, straight from task_capabilities (AD-4): the
   * columns it may move the task to, in enum order, and the ids of the
   * slots it may answer. Nothing else decides which actions are offered.
   */
  allowedMoves: TaskColumn[]
  respondableSlotIds: string[]
  /** The slots it may hand back (On it, its own), from task_capabilities. */
  handBackSlotIds: string[]
  /**
   * Whether it may Mark done or Send back (For Review, and it is the
   * approver) and Reopen (Done, and it is the approver), from
   * task_capabilities.
   */
  canReview: boolean
  canReopen: boolean
  /**
   * Whether it may manage the task (Delete; Story 3.7 adds Edit): it is the
   * task's approver. From task_capabilities.
   */
  canManage: boolean
  /**
   * Whether it may reassign the task's slots: it is the approver and the
   * task isn't Done. From task_capabilities.
   */
  canReassign: boolean
  /**
   * The slots it may add deliverable links to, the slots it may remove them
   * from as the slot's holder, and whether it may remove any link on the task
   * (the approver): from task_capabilities, never decided here.
   */
  deliverableAddSlotIds: string[]
  deliverableRemoveSlotIds: string[]
  canRemoveDeliverables: boolean
  /**
   * The task's version, `updated_at` exactly as PostgREST returned it, which
   * a confirmation passes back (AD-21). Never parsed: a `Date` would drop
   * its microseconds.
   */
  updatedAt: string
  /**
   * The column's version, `moved_at` exactly as PostgREST returned it, which
   * a move passes back (AD-21). Never parsed.
   */
  movedAt: string
  /** Resolved here for the same client-bundle reason as TaskFormOptions's (./task-form.ts). */
  roleLabels: Record<ProductionRole, string>
}

/**
 * Everything Task detail shows (wrapped in `cache`, so the page and its
 * `generateMetadata` share one read), read as the caller (RLS decides what that
 * is), or null when the id is malformed or names no task the caller can
 * read. Throws on any query error.
 *
 * The task (with its owner's name and any revision note), its slots,
 * task_capabilities and its deliverable links are read together; the names of the slot members and the
 * note's author (from member_directory, never `members`) and the readable
 * reasons then follow, since they need those rows.
 */
export const getTaskDetail = cache(async function getTaskDetail(
  id: string
): Promise<TaskDetail | null> {
  if (!taskIdSchema.safeParse(id).success) return null

  const supabase = await createClient()

  const [taskResult, slotsResult, capabilitiesResult, links] =
    await Promise.all([
      supabase
        .from("tasks")
        .select(
          "id, title, description, due_at, reference_urls, column, revision_note, revision_note_by, revision_note_at, created_by, updated_at, moved_at, done_at, owning_section_id, owning_desk_id, sections(name), desks(name)"
        )
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("task_assignments")
        .select("id, member_id, role, state, updated_at")
        .eq("task_id", id)
        .order("created_at")
        .order("id"),
      supabase.rpc("task_capabilities", { ids: [id] }),
      getDeliverableLinks([id]),
    ])

  if (taskResult.error) {
    throw new Error("getTaskDetail: reading tasks failed", {
      cause: taskResult.error,
    })
  }
  if (slotsResult.error) {
    throw new Error("getTaskDetail: reading task_assignments failed", {
      cause: slotsResult.error,
    })
  }
  if (capabilitiesResult.error) {
    throw new Error("getTaskDetail: reading task_capabilities failed", {
      cause: capabilitiesResult.error,
    })
  }

  const task = taskResult.data
  if (!task) return null

  const slots = slotsResult.data ?? []
  const capabilities = (capabilitiesResult.data ?? []).find(
    (row) => row.task_id === task.id
  )

  const memberIds = [
    ...new Set([
      ...slots.map((slot) => slot.member_id),
      ...(task.revision_note_by !== null ? [task.revision_note_by] : []),
      ...(task.created_by !== null ? [task.created_by] : []),
    ]),
  ]
  const slotIds = slots.map((slot) => slot.id)

  const [membersResult, reasonsResult] = await Promise.all([
    memberIds.length > 0
      ? supabase.from("member_directory").select("id, name").in("id", memberIds)
      : Promise.resolve({ data: [], error: null }),
    slotIds.length > 0
      ? supabase
          .from("assignment_reasons")
          .select("assignment_id, reason")
          .in("assignment_id", slotIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  if (membersResult.error) {
    throw new Error("getTaskDetail: reading member_directory failed", {
      cause: membersResult.error,
    })
  }
  if (reasonsResult.error) {
    throw new Error("getTaskDetail: reading assignment_reasons failed", {
      cause: reasonsResult.error,
    })
  }

  const nameById = nameMap(membersResult.data ?? [])
  const reasonBySlotId = new Map<string, string>(
    (reasonsResult.data ?? []).map((row) => [row.assignment_id, row.reason])
  )

  return {
    id: task.id,
    title: task.title,
    description: task.description,
    assignerName:
      (task.created_by !== null ? nameById.get(task.created_by) : undefined) ??
      ASSIGNER_FALLBACK,
    ownerName: task.sections?.name ?? task.desks?.name ?? "",
    ownerId: task.owning_section_id ?? task.owning_desk_id ?? "",
    dueAt: task.due_at,
    referenceUrls: task.reference_urls,
    doneAt: task.done_at ?? null,
    column: task.column,
    revisionNote:
      task.revision_note !== null && task.revision_note_at !== null
        ? {
            text: task.revision_note,
            byName:
              (task.revision_note_by !== null
                ? nameById.get(task.revision_note_by)
                : undefined) ?? FORMER_MEMBER,
            at: task.revision_note_at,
          }
        : null,
    slots: slots.map((slot) => ({
      id: slot.id,
      role: slot.role,
      memberId: slot.member_id,
      memberName: nameById.get(slot.member_id) ?? FORMER_MEMBER,
      initials: initialsOf(nameById.get(slot.member_id) ?? FORMER_MEMBER),
      state: slot.state,
      reason: reasonBySlotId.get(slot.id) ?? null,
      updatedAt: slot.updated_at,
      links: links
        .filter((link) => link.slotId === slot.id)
        .map((link) => ({
          id: link.id,
          url: link.url,
          addedByName:
            link.addedBy === slot.member_id ? null : link.addedByName,
        })),
    })),
    allowedMoves: capabilities?.allowed_moves ?? [],
    respondableSlotIds: capabilities?.respondable_slot_ids ?? [],
    handBackSlotIds: capabilities?.hand_back_slot_ids ?? [],
    canReview: capabilities?.can_review ?? false,
    canReopen: capabilities?.can_reopen ?? false,
    canManage: capabilities?.can_manage ?? false,
    canReassign: capabilities?.can_reassign ?? false,
    deliverableAddSlotIds: capabilities?.deliverable_add_slot_ids ?? [],
    deliverableRemoveSlotIds: capabilities?.deliverable_remove_slot_ids ?? [],
    canRemoveDeliverables: capabilities?.can_remove_deliverables ?? false,
    updatedAt: task.updated_at,
    movedAt: task.moved_at,
    roleLabels: PRODUCTION_ROLE_LABELS,
  }
})
