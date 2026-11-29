"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { useRouter } from "next/navigation"
import { zodResolver } from "@hookform/resolvers/zod"
import {
  Controller,
  useFieldArray,
  useForm,
  useWatch,
  type Control,
  type FieldErrors,
  type Resolver,
  type UseFormSetValue,
} from "react-hook-form"
import { toast } from "@/components/ui/toast"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { clientEnv } from "@/lib/env.client"
import { refreshAfterFailure } from "@/lib/refresh-after-failure"
import { phtInputToUtc } from "@/lib/time"

import {
  createTaskAction,
  updateTaskAction,
  type CreateTaskState,
  type UpdateTaskState,
} from "../actions"
import { duePresets, type DuePreset } from "../due-presets"
import {
  slotHasLinksMessage,
  slotHasLinksRole,
  taskErrorMessage,
  type TaskErrorCode,
} from "../errors"
import { ReferenceLinksField } from "./reference-links-field"
import {
  buildMessengerMessage,
  type MessengerDeliverables,
  type MessengerSlot,
} from "../messenger"
import type { TaskEdit, TaskEditSlot } from "../queries/task-edit"
import type { SlotMemberOption, TaskFormOptions } from "../queries/task-form"
import {
  PRODUCTION_ROLES,
  taskCreateSchema,
  taskUpdateSchema,
  type TaskCreateInput,
  type TaskUpdateSlotInput,
} from "../schemas"
import { reassignRowLabel } from "../reassign"
import { copyForMessengerAction } from "./messenger-toast"

const noSubscription = () => () => {}

const EMPTY_SLOT = { role: PRODUCTION_ROLES[0], memberId: "" } as const

/**
 * The form's values in either mode. In edit mode `taskId`, and each existing
 * slot's `id` and `loadedMemberId` (the member it loaded with, so a save over
 * a reassignment since is refused as stale), ride along unseen; the owner
 * stays null, since edit mode never shows or sends it.
 */
export type TaskFormValues = Omit<TaskCreateInput, "slots"> & {
  taskId?: string
  /** Edit mode: the links as loaded, which a save never refuses. */
  loadedReferenceUrls?: string[]
  slots: TaskUpdateSlotInput[]
}

type OwnerDefaults = {
  owningSectionId: string | null
  owningDeskId: string | null
}

function emptyValues(
  owner?: OwnerDefaults,
  dueAt: string = ""
): TaskFormValues {
  return {
    title: "",
    description: null,
    owningSectionId: owner?.owningSectionId ?? null,
    owningDeskId: owner?.owningDeskId ?? null,
    dueAt,
    referenceUrls: [""],
    slots: [{ ...EMPTY_SLOT }],
  }
}

/** `section:<id>` / `desk:<id>` as the form's two owner fields. */
function ownerDefaults(owner: string | undefined): OwnerDefaults | undefined {
  if (!owner) return undefined
  const sep = owner.indexOf(":")
  const kind = owner.slice(0, sep)
  const id = owner.slice(sep + 1)
  return {
    owningSectionId: kind === "section" ? id : null,
    owningDeskId: kind === "desk" ? id : null,
  }
}

function editValues(task: TaskEdit): TaskFormValues {
  return {
    taskId: task.id,
    title: task.title,
    description: task.description,
    owningSectionId: null,
    owningDeskId: null,
    dueAt: task.dueAtInput,
    referenceUrls:
      task.referenceUrls.length > 0 ? [...task.referenceUrls] : [""],
    loadedReferenceUrls: [...task.referenceUrls],
    slots: task.slots.map((slot) => ({
      id: slot.id,
      loadedMemberId: slot.memberId,
      role: slot.role,
      memberId: slot.memberId,
    })),
  }
}

// Empty link rows are dropped before the schema sees them (they are dropped on
// save), and its errors, numbered by the rows it was given, are put back on
// the rows the form shows.
function dropEmptyLinks(
  resolver: Resolver<TaskFormValues>
): Resolver<TaskFormValues> {
  return async (values, context, options) => {
    const rows = values.referenceUrls ?? []
    const kept = rows.flatMap((row, index) =>
      row.trim() !== "" ? [index] : []
    )
    const result = await resolver(
      { ...values, referenceUrls: kept.map((index) => rows[index]) },
      context,
      options
    )
    const linkErrors = result.errors.referenceUrls
    if (!Array.isArray(linkErrors)) return result
    const remapped: typeof linkErrors = []
    linkErrors.forEach((error, k) => {
      if (error) remapped[kept[k]] = error
    })
    return {
      ...result,
      errors: { ...result.errors, referenceUrls: remapped },
    } as typeof result
  }
}

// Each mode validates with its own action's schema, so the form refuses
// exactly what the action would. Both read these values: create's drops the
// ids, update's the owner (which its schema doesn't know, hence the wider
// cast) and requires the taskId edit mode always holds.
const createResolver = dropEmptyLinks(
  zodResolver(taskCreateSchema) as Resolver<TaskFormValues>
)
const updateResolver = dropEmptyLinks(
  zodResolver(taskUpdateSchema) as unknown as Resolver<TaskFormValues>
)

// The refusals after which the page re-reads the task, so the keyed form
// opens again on the latest (UX-DR56), or the page shows why it can't: the
// task changed, went or left the caller's hands, the caller is no longer
// active, a member the form offered has left, or the task was marked Done
// (its slots then show read-only).
const RELOAD_CODES: ReadonlySet<TaskErrorCode> = new Set([
  "tasks.stale",
  "tasks.not_found",
  "tasks.not_approver",
  "auth.not_active",
  "tasks.invalid_slot_member",
  "tasks.not_allowed",
])

// "" -> null so an untouched optional field submits as null, matching
// taskCreateSchema's `.nullable()` fields (not `.optional()`: the value is
// always present, sometimes empty).
function blankToNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null
}

// The slots as they stand once the save is done: a slot that kept its member
// keeps the loaded name and state (edit mode only), anything else is awaiting
// a reply from the member the picker shows. Null when a name is unknown.
function messengerSlots(
  data: TaskFormValues,
  options: TaskFormOptions,
  task: TaskEdit | undefined
): MessengerSlot[] | null {
  const slots: MessengerSlot[] = []
  for (const slot of data.slots) {
    const loaded =
      slot.id !== undefined
        ? task?.slots.find((own) => own.id === slot.id)
        : undefined
    if (loaded !== undefined && slot.memberId === loaded.memberId) {
      slots.push({
        role: slot.role,
        memberName: loaded.memberName,
        state: loaded.state,
      })
      continue
    }
    const picked = options.allMembers.find(
      (member) => member.id === slot.memberId
    )
    if (picked === undefined) return null
    slots.push({
      role: slot.role,
      memberName: picked.name,
      state: "awaiting_response",
    })
  }
  return slots
}

// The task is saved by now, so a message that can't be built must not turn
// the save into a failure: the toast just loses its action.
function messengerMessage(
  taskId: string,
  data: TaskFormValues,
  options: TaskFormOptions,
  deliverables: MessengerDeliverables[],
  task?: TaskEdit
): string | null {
  try {
    const slots = messengerSlots(data, options, task)
    if (slots === null) return null
    return buildMessengerMessage(
      {
        id: taskId,
        title: data.title,
        slots,
        dueAt: phtInputToUtc(data.dueAt),
        referenceUrls: data.referenceUrls,
        deliverables,
      },
      clientEnv.NEXT_PUBLIC_SITE_URL,
      options.roleLabels
    )
  } catch {
    return null
  }
}

/**
 * The admin task form (spec-1-5-admin-task-creation.md): title, description,
 * one owner (a content section or a desk, never Writers — `options.owners`
 * simply never includes it), one or more role slots, a due date entered in
 * PHT, and up to five optional reference links. On success it toasts "Task created"
 * and resets, keeping the owner so an admin creating several tasks for the
 * same section or desk doesn't re-pick it every time.
 *
 * Given a `task`, it edits that task instead (Story 3.7): prefilled, the
 * owner and each existing slot's role read-only, **Save changes**. A Done
 * task's slots are read-only too (no add, remove or member change), since
 * update_task takes only its text. A save
 * toasts "Task saved." (with Copy for Messenger when a slot got a new
 * member) and goes to Task detail. A stale, missing or refused save toasts
 * its copy and re-reads the page, whose key on the task's version and slots
 * remounts this form on the latest; any other failure keeps what was typed.
 */
export function TaskForm({
  options,
  task,
  defaultValues,
  onCreated,
  onDirtyChange,
  onPendingChange,
  formId,
  hideSubmit = false,
  idPrefix = "task",
  onCopied,
}: {
  options: TaskFormOptions
  task?: TaskEdit
  /** Create mode's prefills: an owner (`section:<id>` / `desk:<id>`) and a due value. */
  defaultValues?: { owner?: string; dueAt?: string }
  /**
   * Create mode, the New task sheet's: called with the new id and the
   * Messenger text (null when it can't be built) in place of the form's own
   * "Task created" toast and reset.
   */
  onCreated?: (id: string, message: string | null) => void
  /** Whether the form now differs from its prefills. */
  onDirtyChange?: (dirty: boolean) => void
  /** Whether a save is in flight (the sheet's footer button waits on it). */
  onPendingChange?: (pending: boolean) => void
  /** The form's id, so a button outside it can submit it with `form=`. */
  formId?: string
  /** Leaves the submit button to that outside button. */
  hideSubmit?: boolean
  /**
   * Prefixes every field id (`<prefix>-title`, `<prefix>-owner`…), so two
   * forms on one page (the New task sheet over the edit page) never share ids.
   */
  idPrefix?: string
  /** Called after a Copy for Messenger from a toast that worked. */
  onCopied?: () => void | Promise<unknown>
}) {
  const router = useRouter()
  // Set once an edit is saved, so nothing resends it while the page leaves.
  const [leaving, setLeaving] = useState(false)
  // Edit mode's Cancel asks before throwing changes away.
  const [asking, setAsking] = useState(false)
  const {
    register,
    handleSubmit,
    control,
    setValue,
    trigger,
    setError,
    clearErrors,
    getValues,
    reset,
    formState: { errors, isSubmitting, isSubmitted, isDirty },
  } = useForm<TaskFormValues>({
    // A field shows its error once it is left, then re-checks as it is
    // typed in. Only the registered inputs blur into validation: the Selects
    // get no onBlur, since opening one blurs its trigger and would flag it
    // mid-choice, so they wait for submit, then re-check on change. Under
    // this mode useFieldArray also re-checks `slots` after every Add slot and
    // Remove, which would flag untouched slot rows (an empty member reads as
    // "Choose a member"), so the slot errors render only once the form has
    // been submitted.
    mode: "onTouched",
    resolver: task ? updateResolver : createResolver,
    defaultValues: task
      ? editValues(task)
      : emptyValues(ownerDefaults(defaultValues?.owner), defaultValues?.dueAt),
  })

  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])
  // A reload or a closed tab would lose an edit's changes; the browser asks
  // first. In-app link clicks aren't guarded (deferred-work.md).
  const guardUnload = task !== undefined && isDirty && !leaving
  useEffect(() => {
    if (!guardUnload) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [guardUnload])
  useEffect(() => {
    onPendingChange?.(isSubmitting)
  }, [isSubmitting, onPendingChange])

  // Computed after mount: the server's clock may sit on the other side of
  // midnight from the browser's, and a mismatch would break hydration.
  const mounted = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false
  )
  const presets: DuePreset[] = mounted ? duePresets(new Date()) : []

  const { fields, append, remove, insert } = useFieldArray({
    control,
    name: "slots",
  })
  // The slot update_task refused to drop because it holds deliverable links,
  // put back where it was with the message under its row; focus then goes to
  // its member picker.
  const [linkRefusal, setLinkRefusal] = useState<{
    slotId: string
    message: string
  } | null>(null)
  // A fresh object each time, so a second refusal of the same slot refocuses.
  const [focusSlot, setFocusSlot] = useState<{ slotId: string } | null>(null)
  useEffect(() => {
    if (focusSlot === null) return
    const index = getValues("slots").findIndex(
      (slot) => slot.id === focusSlot.slotId
    )
    document.getElementById(`${idPrefix}-slot-${index}-member`)?.focus()
  }, [focusSlot, getValues, idPrefix])

  const owningSectionId = useWatch({ control, name: "owningSectionId" })
  const owningDeskId = useWatch({ control, name: "owningDeskId" })
  const ownerValue = owningSectionId
    ? `section:${owningSectionId}`
    : owningDeskId
      ? `desk:${owningDeskId}`
      : ""

  const existingSlots = new Map<string, TaskEditSlot>(
    (task?.slots ?? []).map((slot) => [slot.id, slot])
  )
  // A Done task is text-only: its slots can't change.
  const slotsLocked = task?.done === true

  function handleOwnerChange(value: string) {
    // Split on the first ":" only: `owner.id` is a slug from a closed,
    // colon-free reference set today, but the value itself is built as
    // `${kind}:${id}`, so a naive split(":") would still silently truncate
    // an id that ever did contain one.
    const sep = value.indexOf(":")
    const kind = value.slice(0, sep)
    const id = value.slice(sep + 1)
    // Set both, then check both. Validating on each setValue would check
    // "exactly one owner" between the two, while both are null, and pin that
    // error on the owner field; setting the desk only re-checks the desk.
    setValue("owningSectionId", kind === "section" ? id : null, {
      shouldDirty: true,
    })
    setValue("owningDeskId", kind === "desk" ? id : null, {
      shouldDirty: true,
    })
    void trigger(["owningSectionId", "owningDeskId"])
  }

  // The server refused the list: its copy sits under the field, not in a
  // toast, and clears with the next submit's validation.
  function showLinksRefused() {
    // Array fields carry a `root` error, which react-hook-form's name type
    // leaves out for this shape.
    setError("referenceUrls.root" as "referenceUrls", {
      message: taskErrorMessage("tasks.invalid_links"),
    })
  }

  async function onCreate(data: TaskFormValues) {
    let result: CreateTaskState
    try {
      result = await createTaskAction(data)
    } catch {
      toast.error(taskErrorMessage("tasks.create_failed"))
      return
    }
    if (!result.ok) {
      if (result.code === "tasks.invalid_links") {
        showLinksRefused()
        return
      }
      toast.error(taskErrorMessage(result.code))
      return
    }
    // A new task has no deliverable links.
    const text = messengerMessage(result.data.id, data, options, [])
    if (onCreated) {
      onCreated(result.data.id, text)
      return
    }
    toast.success(
      "Task created",
      text === null ? undefined : copyForMessengerAction(text, onCopied)
    )
    reset(
      emptyValues({
        owningSectionId: data.owningSectionId,
        owningDeskId: data.owningDeskId,
      })
    )
  }

  // Puts back the stored slot the save left out and the database refused to
  // drop, at its old place, keeping every other edit. False when no stored
  // slot is missing (the page then shows the refusal as any other).
  function restoreLinkedSlot(role: string | null): boolean {
    const present = new Set(
      getValues("slots").flatMap((slot) => (slot.id ? [slot.id] : []))
    )
    const missing = (task?.slots ?? [])
      .map((slot, index) => ({ slot, index }))
      .filter(({ slot }) => !present.has(slot.id))
      .filter(({ slot }) => role === null || slot.role === role)
    const found =
      missing.find(({ slot }) => slot.linkCount > 0) ?? missing.at(0)
    if (!found) return false
    const { slot, index } = found
    const at = Math.min(index, getValues("slots").length)
    insert(at, {
      id: slot.id,
      loadedMemberId: slot.memberId,
      role: slot.role,
      memberId: slot.memberId,
    })
    setLinkRefusal({
      slotId: slot.id,
      message: slotHasLinksMessage(options.roleLabels[slot.role]),
    })
    setFocusSlot({ slotId: slot.id })
    return true
  }

  async function onUpdate(data: TaskFormValues) {
    setLinkRefusal(null)
    let result: UpdateTaskState
    try {
      result = await updateTaskAction(data)
    } catch {
      toast.error(taskErrorMessage("tasks.save_failed"))
      return
    }
    if (!result.ok) {
      if (result.code === "tasks.invalid_links") {
        showLinksRefused()
        return
      }
      if (
        result.code === "tasks.slot_has_links" &&
        restoreLinkedSlot(slotHasLinksRole(result.params))
      ) {
        return
      }
      toast.error(taskErrorMessage(result.code))
      if (RELOAD_CODES.has(result.code)) refreshAfterFailure(router)
      return
    }
    const { taskId, newAssignee } = result.data
    const text = newAssignee
      ? messengerMessage(taskId, data, options, task?.deliverables ?? [], task)
      : null
    toast.success(
      "Task saved.",
      text === null ? undefined : copyForMessengerAction(text, onCopied)
    )
    setLeaving(true)
    router.push(`/dashboard/tasks/${taskId}`)
  }

  // react-hook-form focuses only the fields it registered; the link rows
  // aren't, so the first row with an error gets focus when no field above
  // them has one.
  function focusFirstLinkError(invalid: FieldErrors<TaskFormValues>) {
    if (
      invalid.title ||
      invalid.description ||
      invalid.owningSectionId ||
      invalid.dueAt
    ) {
      return
    }
    const rows = invalid.referenceUrls
    if (!Array.isArray(rows)) return
    const first = rows.findIndex(Boolean)
    if (first !== -1) {
      document.getElementById(`${idPrefix}-reference-link-${first}`)?.focus()
    }
  }

  const slotsRootError = isSubmitted ? errors.slots?.root : undefined

  return (
    <form
      id={formId}
      onSubmit={handleSubmit(task ? onUpdate : onCreate, focusFirstLinkError)}
      noValidate
      className="flex flex-col gap-6"
    >
      <FieldGroup>
        <Field data-invalid={!!errors.title || undefined}>
          <FieldLabel htmlFor={`${idPrefix}-title`}>Title</FieldLabel>
          <Input
            id={`${idPrefix}-title`}
            aria-invalid={!!errors.title}
            {...register("title")}
          />
          <FieldError errors={[errors.title]} />
        </Field>

        <Field data-invalid={!!errors.description || undefined}>
          <FieldLabel htmlFor={`${idPrefix}-description`}>
            Description
          </FieldLabel>
          <Textarea
            id={`${idPrefix}-description`}
            aria-invalid={!!errors.description}
            {...register("description", { setValueAs: blankToNull })}
          />
          <FieldError errors={[errors.description]} />
        </Field>

        {task ? (
          // Fixed at creation: shown, never sent.
          <Field aria-labelledby={`${idPrefix}-owner-label`}>
            <FieldTitle id={`${idPrefix}-owner-label`}>Owner</FieldTitle>
            <p className="flex min-h-8 items-center">{task.ownerName}</p>
          </Field>
        ) : (
          <Field data-invalid={!!errors.owningSectionId || undefined}>
            <FieldLabel htmlFor={`${idPrefix}-owner`}>Owner</FieldLabel>
            <Select value={ownerValue} onValueChange={handleOwnerChange}>
              <SelectTrigger
                id={`${idPrefix}-owner`}
                aria-invalid={!!errors.owningSectionId}
              >
                <SelectValue placeholder="Choose an owner" />
              </SelectTrigger>
              <SelectContent>
                {options.owners.map((owner) => (
                  <SelectItem
                    key={`${owner.kind}:${owner.id}`}
                    value={`${owner.kind}:${owner.id}`}
                  >
                    {owner.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError errors={[errors.owningSectionId]} />
          </Field>
        )}

        <Field data-invalid={!!errors.dueAt || undefined}>
          <FieldLabel htmlFor={`${idPrefix}-due-at`}>Due date</FieldLabel>
          <Input
            id={`${idPrefix}-due-at`}
            type="datetime-local"
            aria-invalid={!!errors.dueAt}
            {...register("dueAt")}
          />
          {presets.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {presets.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    setValue("dueAt", preset.value, {
                      shouldValidate: true,
                      shouldDirty: true,
                      shouldTouch: true,
                    })
                  }
                  className="inline-flex min-h-11 items-center rounded-full border border-chip-edge bg-card px-3 text-sm font-medium text-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:min-h-9"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}
          <FieldError errors={[errors.dueAt]} />
        </Field>

        <ReferenceLinksField
          idPrefix={idPrefix}
          control={control}
          setValue={setValue}
          trigger={trigger}
          clearErrors={clearErrors}
          errors={errors}
          loaded={task?.referenceUrls}
        />

        <FieldSet>
          <FieldLegend>Role slots</FieldLegend>
          <div className="flex flex-col gap-3">
            {fields.map((field, index) => (
              <SlotRow
                key={field.id}
                idPrefix={idPrefix}
                index={index}
                options={options}
                existingSlots={existingSlots}
                readOnly={slotsLocked}
                control={control}
                setValue={setValue}
                errors={errors}
                showErrors={isSubmitted}
                linkRefusal={linkRefusal}
                onRemove={
                  !slotsLocked && fields.length > 1
                    ? () => remove(index)
                    : undefined
                }
              />
            ))}
          </div>
          {!slotsLocked && (
            <Button
              type="button"
              variant="outline"
              onClick={() => append({ ...EMPTY_SLOT })}
            >
              Add slot
            </Button>
          )}
          <FieldError errors={[slotsRootError]} />
        </FieldSet>
      </FieldGroup>

      {!hideSubmit && (
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={isSubmitting || leaving}>
            {task ? "Save changes" : "Create task"}
          </Button>
          {task && (
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting || leaving}
              onClick={() => {
                if (isDirty) setAsking(true)
                else router.push(`/dashboard/tasks/${task.id}`)
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      )}
      {task && (
        <AlertDialog open={asking} onOpenChange={setAsking}>
          <AlertDialogContent aria-describedby={undefined}>
            <AlertDialogHeader>
              <AlertDialogTitle>Discard your changes?</AlertDialogTitle>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogAction
                variant="outline"
                onClick={() => {
                  setLeaving(true)
                  router.push(`/dashboard/tasks/${task.id}`)
                }}
              >
                Discard changes
              </AlertDialogAction>
              <AlertDialogCancel variant="default">
                Keep editing
              </AlertDialogCancel>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </form>
  )
}

// With the load read in, a member shows as the reassign picker lists them.
function memberLabel(member: SlotMemberOption): string {
  return member.openSlots === undefined
    ? member.name
    : reassignRowLabel({
        id: member.id,
        name: member.name,
        openSlots: member.openSlots,
        current: false,
      })
}

function SlotRow({
  idPrefix,
  index,
  options,
  existingSlots,
  readOnly,
  control,
  setValue,
  errors,
  showErrors,
  linkRefusal,
  onRemove,
}: {
  idPrefix: string
  index: number
  options: TaskFormOptions
  /** Edit mode's slots as loaded, by id; empty when creating. */
  existingSlots: Map<string, TaskEditSlot>
  /** A Done task's slot: its member shows as text, like its role. */
  readOnly: boolean
  control: Control<TaskFormValues>
  setValue: UseFormSetValue<TaskFormValues>
  errors: FieldErrors<TaskFormValues>
  /** False until the form is submitted: see the useForm comment. */
  showErrors: boolean
  /** The refusal to drop a slot that holds deliverable links, with that slot's id. */
  linkRefusal: { slotId: string; message: string } | null
  onRemove?: () => void
}) {
  const role = useWatch({ control, name: `slots.${index}.role` })
  const slotId = useWatch({ control, name: `slots.${index}.id` })
  const memberId = useWatch({ control, name: `slots.${index}.memberId` })
  // An existing slot keeps its role (changing it is a remove and an add).
  const existing = slotId !== undefined ? existingSlots.get(slotId) : undefined
  const previousRole = useRef(role)
  const roleMembers = options.slotMembersByRole[role] ?? []
  // An existing slot whose member isn't on the role's desk list opens on
  // everyone, so its member shows as chosen.
  const [showEveryone, setShowEveryone] = useState(
    () =>
      existing !== undefined &&
      !roleMembers.some((member) => member.id === existing.memberId)
  )
  // A member the pickers no longer offer (not active any more) is kept as
  // an option, under the name the read gave them ("Former member").
  const formerMember: SlotMemberOption | null =
    existing !== undefined &&
    !options.allMembers.some((member) => member.id === existing.memberId)
      ? { id: existing.memberId, name: existing.memberName }
      : null
  const listed = [
    ...(showEveryone || roleMembers.length === 0
      ? options.allMembers
      : roleMembers),
    ...(formerMember ? [formerMember] : []),
  ]
  // The member the slot holds now stays in its list whatever Show everyone
  // says, so the Select never shows blank while that member still submits.
  const current =
    memberId !== "" && !listed.some((member) => member.id === memberId)
      ? options.allMembers.find((member) => member.id === memberId)
      : undefined
  const memberOptions = current ? [...listed, current] : listed
  const rowErrors = showErrors ? errors.slots?.[index] : undefined
  const refusal =
    slotId !== undefined && linkRefusal?.slotId === slotId
      ? linkRefusal.message
      : null
  const refusalId = `${idPrefix}-slot-${index}-links-refusal`

  // A member chosen for the old role isn't necessarily valid for the new
  // one, and the Select would just show it as unselected without this: the
  // stale id stays in form state and would still submit if the admin didn't
  // notice and re-pick.
  useEffect(() => {
    if (previousRole.current !== role) {
      previousRole.current = role
      setValue(`slots.${index}.memberId`, "", { shouldValidate: false })
    }
  }, [role, index, setValue])

  return (
    <div className="rounded-lg bg-muted p-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        {existing ? (
          <Field
            className="flex-1"
            aria-labelledby={`${idPrefix}-slot-${index}-role-label`}
          >
            <FieldTitle id={`${idPrefix}-slot-${index}-role-label`}>
              Role
            </FieldTitle>
            <p className="flex min-h-8 items-center">
              {options.roleLabels[existing.role]}
            </p>
            {existing.linkCount > 0 && (
              <p className="text-sm text-muted-foreground">
                {existing.linkCount === 1
                  ? "1 deliverable link"
                  : `${existing.linkCount} deliverable links`}
              </p>
            )}
          </Field>
        ) : (
          <Field
            className="flex-1"
            data-invalid={!!rowErrors?.role || undefined}
          >
            <FieldLabel htmlFor={`${idPrefix}-slot-${index}-role`}>
              Role
            </FieldLabel>
            <Controller
              control={control}
              name={`slots.${index}.role`}
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger
                    id={`${idPrefix}-slot-${index}-role`}
                    aria-invalid={!!rowErrors?.role}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRODUCTION_ROLES.map((productionRole) => (
                      <SelectItem key={productionRole} value={productionRole}>
                        {options.roleLabels[productionRole]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            <FieldError errors={[rowErrors?.role]} />
          </Field>
        )}

        {readOnly && existing ? (
          <Field
            className="flex-1"
            aria-labelledby={`${idPrefix}-slot-${index}-member-label`}
          >
            <FieldTitle id={`${idPrefix}-slot-${index}-member-label`}>
              Member
            </FieldTitle>
            <p className="flex min-h-8 items-center">{existing.memberName}</p>
          </Field>
        ) : (
          <Field
            className="flex-1"
            data-invalid={!!rowErrors?.memberId || undefined}
          >
            <FieldLabel htmlFor={`${idPrefix}-slot-${index}-member`}>
              Member
            </FieldLabel>
            <Controller
              control={control}
              name={`slots.${index}.memberId`}
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger
                    id={`${idPrefix}-slot-${index}-member`}
                    aria-invalid={!!rowErrors?.memberId}
                    aria-describedby={refusal !== null ? refusalId : undefined}
                  >
                    <SelectValue placeholder="Choose a member" />
                  </SelectTrigger>
                  <SelectContent>
                    {memberOptions.map((member) => (
                      <SelectItem key={member.id} value={member.id}>
                        {memberLabel(member)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            <FieldError errors={[rowErrors?.memberId]} />
            {roleMembers.length > 0 &&
              roleMembers.length < options.allMembers.length && (
                <label className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={showEveryone}
                    onChange={(event) => setShowEveryone(event.target.checked)}
                  />
                  Show everyone
                </label>
              )}
          </Field>
        )}

        {onRemove && (
          <Button
            type="button"
            variant="ghost"
            onClick={onRemove}
            aria-label={`Remove slot ${index + 1}`}
            className="sm:mt-6"
          >
            Remove
          </Button>
        )}
      </div>
      <FieldError id={refusalId} className="mt-2">
        {refusal}
      </FieldError>
    </div>
  )
}
