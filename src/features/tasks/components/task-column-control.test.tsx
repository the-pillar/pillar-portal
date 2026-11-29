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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { TaskColumn } from "../status"
import { TaskColumnControl as Control } from "./task-column-control"
import { TaskMoveProvider } from "./task-move"

// vi.mock factories run before this file's imports, so what they share with
// the tests is created in vi.hoisted.
const { moveTaskAction, refresh, toastError, toastUndo, toastPlain } =
  vi.hoisted(() => ({
    moveTaskAction: vi.fn(),
    refresh: vi.fn(),
    toastError: vi.fn(),
    toastUndo: vi.fn(),
    toastPlain: vi.fn(),
  }))

vi.mock("../actions", () => ({ moveTaskAction }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))
vi.mock("@/components/ui/toast", () => ({
  toast: Object.assign(toastPlain, {
    error: toastError,
    success: vi.fn(),
    undo: toastUndo,
  }),
}))

const MOVED_AT = "2026-11-15T01:02:03.123456+00:00"
const TASK_ID = "00000000-0000-4000-8000-000000000021"

// jsdom implements neither PointerEvent capture nor scrollIntoView, which
// Radix's Select relies on to open/scroll its portal content.
beforeEach(() => {
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.setPointerCapture ??= () => {}
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
})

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

// The provider owns the move; these tests drive the control through it.
function TaskColumnControl({
  taskId,
  column,
  movedAt,
  allowedMoves,
  ...rest
}: {
  taskId: string
  column: TaskColumn
  movedAt: string
  allowedMoves: readonly TaskColumn[]
} & Omit<React.ComponentProps<typeof Control>, never>) {
  return (
    <TaskMoveProvider
      taskId={taskId}
      column={column}
      movedAt={movedAt}
      allowedMoves={allowedMoves}
    >
      <Control {...rest} />
    </TaskMoveProvider>
  )
}

const trigger = () => screen.getByRole("combobox", { name: "Move to…" })

// The column's status, `#task-status`, holding "Status: <label>".
function status(container: HTMLElement) {
  const region = container.querySelector<HTMLElement>("#task-status")
  if (!region) throw new Error("no status")
  return region
}

async function chooseMove(
  user: ReturnType<typeof userEvent.setup>,
  optionName: string
) {
  await user.click(trigger())
  await user.click(await screen.findByRole("option", { name: optionName }))
}

// An action call that stays pending until the test settles it.
function pendingCall() {
  let settle: (value: unknown) => void = () => {}
  moveTaskAction.mockReturnValue(new Promise((resolve) => (settle = resolve)))
  return (value: unknown) => settle(value)
}

describe("TaskColumnControl", () => {
  it.each([
    ["to_do", "To Do", "neutral"],
    ["doing", "Doing", "progress"],
    ["for_review", "For Review", "progress"],
    ["done", "Done", "positive"],
  ] as const)("shows %s as %j beside a %s dot", (column, label, family) => {
    const { container } = render(
      <TaskColumnControl
        taskId={TASK_ID}
        movedAt={MOVED_AT}
        column={column}
        sentBack={false}
        allowedMoves={[]}
      />
    )

    expect(status(container)).toHaveTextContent(`Status: ${label}`)
    const dots = status(container).querySelectorAll("[data-family]")
    expect(dots).toHaveLength(1)
    expect(dots[0]).toHaveAttribute("data-family", family)
    expect(dots[0]).toHaveClass(`bg-status-${family}`)
  })

  it('shows a sent-back task as "Sent back" beside an attention dot', () => {
    const { container } = render(
      <TaskColumnControl
        taskId={TASK_ID}
        movedAt={MOVED_AT}
        column="doing"
        sentBack
        allowedMoves={["to_do", "for_review"]}
      />
    )

    expect(status(container)).toHaveTextContent("Status: Sent back")
    const dot = status(container).querySelector("[data-family]")
    expect(dot).toHaveAttribute("data-family", "attention")
    expect(dot).toHaveClass("bg-status-attention")
  })

  it('shows the moved-to column, not "Sent back", while a move saves, and "Sent back" again if it is refused', async () => {
    const user = userEvent.setup()
    const settle = pendingCall()
    const { container } = render(
      <TaskColumnControl
        taskId={TASK_ID}
        movedAt={MOVED_AT}
        column="doing"
        sentBack
        allowedMoves={["to_do", "for_review"]}
      />
    )

    await chooseMove(user, "For Review")

    await waitFor(() =>
      expect(status(container)).toHaveTextContent("Status: For Review")
    )

    settle({ ok: false, code: "tasks.not_allowed" })
    await waitFor(() =>
      expect(status(container)).toHaveTextContent("Status: Sent back")
    )
  })

  it("puts the status where the page can focus it, in no live region (the toast announces)", () => {
    const { container } = render(
      <TaskColumnControl
        taskId={TASK_ID}
        movedAt={MOVED_AT}
        column="to_do"
        sentBack={false}
        allowedMoves={[]}
      />
    )

    const region = status(container)
    expect(region).not.toHaveAttribute("aria-live")
    expect(region).not.toHaveAttribute("aria-atomic")
    expect(region).toHaveAttribute("tabindex", "-1")
    // Where the review controls put focus once their command is saved.
    expect(region).toHaveAttribute("id", "task-status")
    expect(within(region).getByText("Status:")).toHaveClass("sr-only")
  })

  it("shows no move control when no move is allowed", () => {
    render(
      <TaskColumnControl
        taskId={TASK_ID}
        movedAt={MOVED_AT}
        column="done"
        sentBack={false}
        allowedMoves={[]}
      />
    )

    expect(screen.queryByRole("combobox")).toBeNull()
  })

  it("lists exactly the allowed moves, in the order given", async () => {
    const user = userEvent.setup()
    render(
      <TaskColumnControl
        taskId={TASK_ID}
        movedAt={MOVED_AT}
        column="doing"
        sentBack={false}
        allowedMoves={["to_do", "for_review"]}
      />
    )

    expect(trigger()).toHaveClass("min-h-11")
    await user.click(trigger())
    const listbox = await screen.findByRole("listbox")

    expect(
      within(listbox)
        .getAllByRole("option")
        .map((option) => option.textContent)
    ).toEqual(["To Do", "For Review"])
  })

  it("shows the new column in the live region at once, and keeps the select focusable but inert while the move saves", async () => {
    const user = userEvent.setup()
    const settle = pendingCall()
    const { container } = render(
      <TaskColumnControl
        taskId={TASK_ID}
        movedAt={MOVED_AT}
        column="to_do"
        sentBack={false}
        allowedMoves={["doing", "for_review"]}
      />
    )

    await chooseMove(user, "For Review")

    expect(moveTaskAction).toHaveBeenCalledExactlyOnceWith({
      taskId: TASK_ID,
      toColumn: "for_review",
      expectedMovedAt: MOVED_AT,
    })
    await waitFor(() =>
      expect(status(container)).toHaveTextContent("Status: For Review")
    )
    await waitFor(() =>
      expect(trigger()).toHaveAttribute("aria-disabled", "true")
    )
    expect(trigger()).toBeEnabled()
    expect(trigger()).toHaveFocus()

    await user.click(trigger())
    expect(screen.queryByRole("listbox")).toBeNull()

    settle({ ok: true, data: { column: "for_review" } })
    await waitFor(() => expect(trigger()).not.toHaveAttribute("aria-disabled"))
    expect(moveTaskAction).toHaveBeenCalledOnce()
    expect(toastError).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
  })

  it("keeps focus on the select when moves remain after a move", async () => {
    const user = userEvent.setup()
    moveTaskAction.mockResolvedValue({ ok: true, data: { column: "doing" } })
    const { rerender } = render(
      <TaskColumnControl
        taskId={TASK_ID}
        movedAt={MOVED_AT}
        column="to_do"
        sentBack={false}
        allowedMoves={["doing"]}
      />
    )

    await chooseMove(user, "Doing")
    await waitFor(() => expect(trigger()).not.toHaveAttribute("aria-disabled"))
    // What revalidation hands back: the new column and its moves.
    rerender(
      <TaskColumnControl
        taskId={TASK_ID}
        movedAt={MOVED_AT}
        column="doing"
        sentBack={false}
        allowedMoves={["to_do", "for_review"]}
      />
    )

    expect(trigger()).toHaveFocus()
  })

  it("moves focus to the status when a move leaves no further moves", async () => {
    const user = userEvent.setup()
    moveTaskAction.mockResolvedValue({ ok: true, data: { column: "doing" } })
    const { container, rerender } = render(
      <TaskColumnControl
        taskId={TASK_ID}
        movedAt={MOVED_AT}
        column="to_do"
        sentBack={false}
        allowedMoves={["doing"]}
      />
    )

    await chooseMove(user, "Doing")
    await waitFor(() => expect(trigger()).not.toHaveAttribute("aria-disabled"))
    // The slot was handed back meanwhile, so the viewer has no moves left.
    rerender(
      <TaskColumnControl
        taskId={TASK_ID}
        movedAt={MOVED_AT}
        column="doing"
        sentBack={false}
        allowedMoves={[]}
      />
    )

    expect(screen.queryByRole("combobox")).toBeNull()
    await waitFor(() => expect(status(container)).toHaveFocus())
    expect(status(container)).toHaveTextContent("Status: Doing")
  })

  it("leaves focus alone when the moves go away while focus is elsewhere", () => {
    const { rerender } = render(
      <>
        <button type="button">Elsewhere</button>
        <TaskColumnControl
          taskId={TASK_ID}
          movedAt={MOVED_AT}
          column="to_do"
          sentBack={false}
          allowedMoves={["doing"]}
        />
      </>
    )
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" })
    elsewhere.focus()

    rerender(
      <>
        <button type="button">Elsewhere</button>
        <TaskColumnControl
          taskId={TASK_ID}
          movedAt={MOVED_AT}
          column="doing"
          sentBack={false}
          allowedMoves={[]}
        />
      </>
    )

    expect(elsewhere).toHaveFocus()
  })

  it("rolls the column back in the live region, toasts the error's copy, refreshes and keeps focus when the move is refused", async () => {
    const user = userEvent.setup()
    moveTaskAction.mockResolvedValue({ ok: false, code: "tasks.not_allowed" })
    const { container } = render(
      <TaskColumnControl
        taskId={TASK_ID}
        movedAt={MOVED_AT}
        column="to_do"
        sentBack={false}
        allowedMoves={["doing"]}
      />
    )

    await chooseMove(user, "Doing")

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledExactlyOnceWith(
        "Couldn't save — try again."
      )
    )
    expect(refresh).toHaveBeenCalledOnce()
    await waitFor(() =>
      expect(status(container)).toHaveTextContent("Status: To Do")
    )
    expect(trigger()).toHaveFocus()
  })

  it("toasts 'Couldn't save — try again.', refreshes and keeps focus when the call itself fails", async () => {
    const user = userEvent.setup()
    moveTaskAction.mockRejectedValue(new Error("network"))
    const { container } = render(
      <TaskColumnControl
        taskId={TASK_ID}
        movedAt={MOVED_AT}
        column="to_do"
        sentBack={false}
        allowedMoves={["doing"]}
      />
    )

    await chooseMove(user, "Doing")

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledExactlyOnceWith(
        "Couldn't save — try again."
      )
    )
    expect(refresh).toHaveBeenCalledOnce()
    await waitFor(() =>
      expect(status(container)).toHaveTextContent("Status: To Do")
    )
    expect(trigger()).toHaveFocus()
  })

  it("has no axe violations, with or without the move control", async () => {
    const { container, rerender } = render(
      <TaskColumnControl
        taskId={TASK_ID}
        movedAt={MOVED_AT}
        column="to_do"
        sentBack={false}
        allowedMoves={["doing"]}
      />
    )
    expect(await axeViolations(container)).toEqual([])

    rerender(
      <TaskColumnControl
        taskId={TASK_ID}
        movedAt={MOVED_AT}
        column="done"
        sentBack={false}
        allowedMoves={[]}
      />
    )
    expect(await axeViolations(container)).toEqual([])
  })
})
