"use client"

import type { ReviewQueueTask } from "../queries/review-queue"
import { LinkRow } from "./link-row"
import { TaskCard } from "./task-card"
import { TaskReview } from "./task-review"
import { useLiveQueue } from "./use-live-queue"

// This queue lives on /admin/tasks, which Task detail returns to.
const ADMIN_TASKS_HREF = "/admin/tasks"
const HEADING_ID = "review-queue-heading"

const rowId = (taskId: string) => `review-row-${taskId}`

/**
 * `/admin/tasks`' "Waiting for your review (n)": the tasks
 * `getReviewQueue()` returns (task_capabilities' can_review, AD-4), soonest
 * due first. Each row is the task's card, then (when a role's holder handed
 * links in) one block per role: its label over a link row for each link, so
 * the approver can check the work, then **Mark done** named for its task.
 * Send back with note stays on Task detail. Rows stay in the order they
 * first rendered, and a refresh adds new ones at the end (useLiveQueue). With no rows the heading stays,
 * without a count, over "Nothing waiting for review.".
 *
 * A reviewed row leaves the page, so focus moves to the next row, else the
 * previous one, else this heading. Rows are focusable (`tabIndex={-1}`) for
 * that. `focusTargetId` (the page's h1) is the last resort, for a failed
 * Mark done whose refresh takes the whole section away.
 */
export function ReviewQueue({
  tasks,
  focusTargetId,
}: {
  tasks: ReviewQueueTask[]
  focusTargetId: string
}) {
  const queue = useLiveQueue({
    items: tasks,
    getId: (task) => task.id,
    getTitle: (task) => task.title,
    rowId: (task) => rowId(task.id),
    headingId: HEADING_ID,
  })
  const rows = queue.items

  return (
    <section aria-labelledby={HEADING_ID} className="mt-6 max-w-2xl">
      <h2
        id={HEADING_ID}
        tabIndex={-1}
        className="rounded-sm font-heading text-heading-sm text-navy outline-offset-2 focus-visible:outline-2"
      >
        {tasks.length > 0
          ? `Waiting for your review (${tasks.length})`
          : "Waiting for your review"}
      </h2>
      <p role="status" className="sr-only">
        {queue.status}
      </p>
      {tasks.length === 0 ? (
        <p className="mt-3 text-muted-foreground">
          Nothing waiting for review.
        </p>
      ) : (
        <ul className="mt-3 flex flex-col gap-3">
          {rows.map((task, index) => {
            const neighbour = rows[index + 1] ?? rows[index - 1]
            return (
              <li
                key={task.id}
                id={rowId(task.id)}
                tabIndex={-1}
                className="rounded-lg outline-offset-2 focus-visible:outline-2"
              >
                <TaskCard task={task} from={ADMIN_TASKS_HREF}>
                  {task.deliverables.map((block) => (
                    <div key={block.role} className="mt-3">
                      <h4 className="text-sm font-semibold">
                        {block.roleLabel}
                      </h4>
                      {block.links.map((link) => (
                        <LinkRow key={link.id} url={link.url} />
                      ))}
                    </div>
                  ))}
                  <TaskReview
                    taskId={task.id}
                    canReview
                    canReopen={false}
                    canSendBack={false}
                    taskTitle={task.title}
                    focusTargetId={neighbour ? rowId(neighbour.id) : HEADING_ID}
                    focusFallbackId={HEADING_ID}
                  />
                </TaskCard>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
