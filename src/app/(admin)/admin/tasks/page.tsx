import type { Metadata } from "next"

import { Button } from "@/components/ui/button"
import { recordCopiedTaskAction } from "@/features/members"
import {
  canCreateTask,
  getHandedBackQueue,
  getReassignOptions,
  getReviewQueue,
  getTaskFormOptions,
  HandedBackQueue,
  HiddenTabCount,
  ReviewQueue,
  NewTaskLink,
  TaskChangesRefresher,
} from "@/features/tasks"

import { requireAdmin } from "../../require-admin"

export const metadata: Metadata = {
  title: "Tasks",
}

const HEADING_ID = "admin-tasks-heading"

// Tasks (spec-1-5-admin-task-creation.md, spec-3-6, spec-3-8, Story 8.21): the viewer's
// Needs reassignment queue, then their review queue (both always show their
// heading, with an empty line when there is nothing), then a New task button
// that opens the layout's sheet (Story 8.8). The admin check comes first, as in the layout,
// which doesn't stop this page rendering; the commands themselves are the
// actual authority (AD-4). Both queues and the form options are read
// together, with no Suspense boundary, so a queue never streams in above
// the button. It listens live (Story 8.22): the refresher refreshes it while
// the tab is hidden too, and waits while a dialog or menu is open, so a
// refresh can't pull a row and its open dialog away mid-note; the queues
// keep their rows' order. A hidden tab's title leads with the review
// count. The reassign picker's
// members are built only when there is a slot to reassign, from the form
// options already read, adding just the load counts. The h1 is the focus
// target when a reviewed or reassigned row leaves the page.
export default async function AdminTasksPage() {
  await requireAdmin()
  const [handedBack, reviewQueue, options, canCreate] = await Promise.all([
    getHandedBackQueue(),
    getReviewQueue(),
    getTaskFormOptions(),
    canCreateTask(),
  ])
  const reassignOptions =
    handedBack.length > 0 ? await getReassignOptions(options) : null

  return (
    <>
      <h1
        id={HEADING_ID}
        tabIndex={-1}
        className="rounded-sm font-heading text-display text-navy outline-offset-2 focus-visible:outline-2"
      >
        Tasks
      </h1>
      <TaskChangesRefresher live />
      <HiddenTabCount count={reviewQueue.length} />
      <HandedBackQueue
        slots={handedBack}
        options={reassignOptions}
        focusTargetId={HEADING_ID}
        onCopied={recordCopiedTaskAction}
      />
      <ReviewQueue tasks={reviewQueue} focusTargetId={HEADING_ID} />
      {canCreate && (
        <Button asChild className="mt-8 min-h-11 px-4">
          <NewTaskLink label="New task" />
        </Button>
      )}
    </>
  )
}
