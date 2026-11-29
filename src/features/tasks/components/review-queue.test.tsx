// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import axe from "axe-core"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { ReviewQueueTask } from "../queries/review-queue"
import { ReviewQueue } from "./review-queue"

// vi.mock factories run before this file's imports, so what they share with
// the tests is created in vi.hoisted.
const {
  markDoneAction,
  sendBackTaskAction,
  reopenTaskAction,
  refresh,
  toastError,
  toastSuccess,
} = vi.hoisted(() => ({
  markDoneAction: vi.fn(),
  sendBackTaskAction: vi.fn(),
  reopenTaskAction: vi.fn(),
  refresh: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}))

vi.mock("../actions", () => ({
  markDoneAction,
  sendBackTaskAction,
  reopenTaskAction,
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))
vi.mock("@/components/ui/toast", () => ({
  toast: { error: toastError, success: toastSuccess },
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

// color-contrast can't be computed in jsdom (it is always "incomplete").
async function axeViolations(node: Element) {
  const results = await axe.run(node, {
    rules: { "color-contrast": { enabled: false } },
  })
  return results.violations
}

const STALE =
  "Something changed since you opened this. Review the latest and try again."

const card = (
  n: number,
  title: string,
  deliverables: ReviewQueueTask["deliverables"] = []
): ReviewQueueTask => ({
  id: `00000000-0000-4000-8000-00000000004${n}`,
  title,
  ownerName: "Layout",
  dueAt: `2099-01-${String(n).padStart(2, "0")}T00:00:00+00:00`,
  column: "for_review",
  overdue: false,
  sentBack: false,
  hasAwaitingResponse: false,
  hasNeedsReassignment: false,
  assignees: [],
  deliverables,
})

const CANVA = "https://www.canva.com/design/DAF123/view"
const DRIVE = "https://drive.google.com/file/d/abc/view"

const SPREAD = card(1, "Lay out the spread", [
  {
    role: "layout_artist",
    roleLabel: "Layout Artist",
    links: [{ id: "l1", url: CANVA }],
  },
  {
    role: "writer",
    roleLabel: "Writer",
    links: [{ id: "l2", url: DRIVE }],
  },
])
const COLUMN = card(2, "Write the column")
const STRIP = card(3, "Draw the strip")

// /admin/tasks as it renders the queue: its h1 is the focus target.
function Page({ tasks }: { tasks: ReviewQueueTask[] }) {
  return (
    <main>
      <h1 id="admin-tasks-heading" tabIndex={-1}>
        Tasks
      </h1>
      <ReviewQueue tasks={tasks} focusTargetId="admin-tasks-heading" />
    </main>
  )
}

const queueHeading = () => document.getElementById("review-queue-heading")!
const row = (task: ReviewQueueTask) =>
  document.getElementById(`review-row-${task.id}`)!
const markDone = (title: string) =>
  screen.getByRole("button", { name: `Mark done, ${title}` })

const REOPEN_ACTION = () => {
  const [, options] = toastSuccess.mock.calls.find(
    ([message]) => message === "Marked done."
  )!
  return options.action as { label: string; onClick: () => Promise<void> }
}

describe("ReviewQueue", () => {
  it("keeps its heading, without a count, over 'Nothing waiting for review.' for an empty queue", () => {
    render(<Page tasks={[]} />)

    const section = screen.getByRole("region", {
      name: "Waiting for your review",
    })
    expect(
      within(section).getByRole("heading", {
        level: 2,
        name: "Waiting for your review",
      })
    ).toBeInTheDocument()
    expect(
      within(section).getByText("Nothing waiting for review.")
    ).toBeInTheDocument()
    expect(within(section).queryByRole("list")).toBeNull()
  })

  it("shows a section headed 'Waiting for your review (n)', one card per task in the order given", () => {
    render(<Page tasks={[SPREAD, COLUMN]} />)

    const section = screen.getByRole("region", {
      name: "Waiting for your review (2)",
    })
    expect(
      within(section).getByRole("heading", {
        level: 2,
        name: "Waiting for your review (2)",
      })
    ).toBeInTheDocument()
    expect(
      within(section)
        .getAllByRole("heading", { level: 3 })
        .map((title) => title.textContent)
    ).toEqual(["Lay out the spread", "Write the column"])
  })

  it("keeps the order rows first rendered in, a new row joining at the end, and moves focus to the neighbor with a message when someone else's change removes the focused row (Story 8.22)", () => {
    const { rerender } = render(<Page tasks={[SPREAD, COLUMN]} />)
    const titles = () =>
      screen
        .getAllByRole("heading", { level: 3 })
        .map((title) => title.textContent)

    // The server now lists the new task first.
    const NEW = { ...card(9, "Cover the fair"), dueAt: "2098-01-01T00:00:00Z" }
    rerender(<Page tasks={[NEW, SPREAD, COLUMN]} />)
    expect(titles()).toEqual([
      "Lay out the spread",
      "Write the column",
      "Cover the fair",
    ])

    markDone("Lay out the spread").focus()
    rerender(<Page tasks={[NEW, COLUMN]} />)

    expect(document.activeElement).toBe(row(COLUMN))
    expect(screen.getByRole("status")).toHaveTextContent(
      "Lay out the spread left the queue."
    )
  })

  it("shows each role's links under its label, in the order given, and nothing for a task without links", () => {
    render(<Page tasks={[SPREAD, COLUMN]} />)

    const spread = within(row(SPREAD))
    expect(
      spread.getAllByRole("heading", { level: 4 }).map((h) => h.textContent)
    ).toEqual(["Layout Artist", "Writer"])
    expect(spread.getByRole("link", { name: /Canva/ })).toHaveAttribute(
      "href",
      CANVA
    )
    expect(
      spread.getByRole("link", { name: /Google Drive|drive/i })
    ).toHaveAttribute("href", DRIVE)

    expect(within(row(COLUMN)).queryByRole("heading", { level: 4 })).toBeNull()
    expect(within(row(COLUMN)).queryAllByRole("link")).toHaveLength(1)
  })

  it("rings a card only for its title link, not for a link row's focus", () => {
    render(<Page tasks={[SPREAD]} />)

    const title = within(row(SPREAD)).getByRole("link", {
      name: "Lay out the spread",
    })
    const canva = within(row(SPREAD)).getByRole("link", { name: /Canva/ })
    expect(title).toHaveAttribute("data-card-title")
    expect(canva).not.toHaveAttribute("data-card-title")
    expect(row(SPREAD).querySelector("article")?.className).toContain(
      "has-[[data-card-title]:focus-visible]:ring-2"
    )
  })

  it("offers only Mark done on each card, named for its task: no Send back, no Reopen", () => {
    render(<Page tasks={[SPREAD, COLUMN]} />)

    for (const title of ["Lay out the spread", "Write the column"]) {
      expect(markDone(title)).toHaveTextContent(/^Mark done$/)
    }
    expect(screen.queryByRole("button", { name: /Send back/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /Reopen/ })).toBeNull()
  })

  it("marks a row done, toasts with Reopen, focuses the next row, and the row leaves with the count", async () => {
    const user = userEvent.setup()
    markDoneAction.mockResolvedValue({ ok: true, data: { column: "done" } })
    const { rerender } = render(<Page tasks={[SPREAD, COLUMN]} />)

    await user.click(markDone("Lay out the spread"))

    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Marked done.", {
        action: { label: "Reopen", onClick: expect.any(Function) },
      })
    )
    expect(markDoneAction).toHaveBeenCalledExactlyOnceWith({
      taskId: SPREAD.id,
    })
    expect(row(COLUMN)).toHaveFocus()

    // What revalidation hands back.
    rerender(<Page tasks={[COLUMN]} />)
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Waiting for your review (1)",
      })
    ).toBeInTheDocument()
    expect(screen.queryByText("Lay out the spread")).toBeNull()
    expect(row(COLUMN)).toHaveFocus()
  })

  it("focuses the previous row when the last one is marked done", async () => {
    const user = userEvent.setup()
    markDoneAction.mockResolvedValue({ ok: true, data: { column: "done" } })
    render(<Page tasks={[SPREAD, COLUMN, STRIP]} />)

    await user.click(markDone("Draw the strip"))

    await waitFor(() => expect(row(COLUMN)).toHaveFocus())
  })

  it("focuses the queue's heading when the only row is marked done, and keeps it over the empty line", async () => {
    const user = userEvent.setup()
    markDoneAction.mockResolvedValue({ ok: true, data: { column: "done" } })
    const { rerender } = render(<Page tasks={[SPREAD]} />)

    await user.click(markDone("Lay out the spread"))
    await waitFor(() => expect(queueHeading()).toHaveFocus())

    rerender(<Page tasks={[]} />)
    expect(screen.getByText("Nothing waiting for review.")).toBeInTheDocument()
    expect(queueHeading()).toHaveFocus()
  })

  it("reopens from the toast after the row has left, then toasts 'Reopened.'", async () => {
    const user = userEvent.setup()
    markDoneAction.mockResolvedValue({ ok: true, data: { column: "done" } })
    reopenTaskAction.mockResolvedValue({ ok: true, data: { column: "doing" } })
    const { rerender } = render(<Page tasks={[SPREAD]} />)

    await user.click(markDone("Lay out the spread"))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled())
    rerender(<Page tasks={[]} />)

    await REOPEN_ACTION().onClick()

    expect(reopenTaskAction).toHaveBeenCalledExactlyOnceWith({
      taskId: SPREAD.id,
    })
    expect(toastSuccess).toHaveBeenLastCalledWith("Reopened.")
  })

  it("toasts the refusal and refreshes when the toast's Reopen is refused or throws", async () => {
    const user = userEvent.setup()
    markDoneAction.mockResolvedValue({ ok: true, data: { column: "done" } })
    reopenTaskAction.mockResolvedValueOnce({ ok: false, code: "tasks.stale" })
    render(<Page tasks={[SPREAD]} />)

    await user.click(markDone("Lay out the spread"))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled())
    const { onClick } = REOPEN_ACTION()

    await onClick()
    expect(toastError).toHaveBeenLastCalledWith(STALE)
    expect(refresh).toHaveBeenCalledOnce()

    reopenTaskAction.mockRejectedValueOnce(new Error("offline"))
    await onClick()
    expect(toastError).toHaveBeenCalledTimes(2)
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(toastSuccess).not.toHaveBeenCalledWith("Reopened.")
  })

  it("leaves focus where the admin moved it while Mark done saved", async () => {
    const user = userEvent.setup()
    let settle: (value: unknown) => void = () => {}
    markDoneAction.mockReturnValue(new Promise((resolve) => (settle = resolve)))
    render(<Page tasks={[SPREAD, COLUMN]} />)

    await user.click(markDone("Lay out the spread"))
    await waitFor(() =>
      expect(markDone("Lay out the spread")).toHaveAttribute(
        "aria-disabled",
        "true"
      )
    )
    // On to the next row while the first one saves.
    markDone("Write the column").focus()

    settle({ ok: true, data: { column: "done" } })

    await waitFor(() => expect(toastSuccess).toHaveBeenCalled())
    expect(markDone("Write the column")).toHaveFocus()
  })

  it("shows the stale line, refreshes, and focuses the next row when the refresh takes the row away", async () => {
    const user = userEvent.setup()
    markDoneAction.mockResolvedValue({ ok: false, code: "tasks.stale" })
    const { rerender } = render(<Page tasks={[SPREAD, COLUMN]} />)

    await user.click(markDone("Lay out the spread"))

    await waitFor(() => expect(toastError).toHaveBeenCalledWith(STALE))
    expect(refresh).toHaveBeenCalledOnce()
    expect(toastSuccess).not.toHaveBeenCalled()
    await waitFor(() =>
      expect(markDone("Lay out the spread")).not.toHaveAttribute(
        "aria-disabled"
      )
    )

    markDone("Lay out the spread").focus()
    rerender(<Page tasks={[COLUMN]} />)
    expect(screen.queryByText("Lay out the spread")).toBeNull()
    expect(row(COLUMN)).toHaveFocus()
  })

  it("has no axe violations, with a row's links showing", async () => {
    const { container } = render(<Page tasks={[SPREAD, COLUMN]} />)

    expect(await axeViolations(container)).toEqual([])
  })
})
