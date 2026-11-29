// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import {
  act,
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import axe from "axe-core"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { TaskColumn } from "../status"
import { TaskColumnControl } from "./task-column-control"
import { TaskMoveProvider, useTaskMove } from "./task-move"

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
const MOVED_AGAIN = "2026-11-15T01:02:09.000000+00:00"
const TASK_ID = "00000000-0000-4000-8000-000000000021"

// Radix's select under userEvent is slow on a busy runner.
configure({ asyncUtilTimeout: 4000 })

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

// A stand-in for a slot row's toast action: reads the provider like
// SlotDeliverables does.
function ToastSend() {
  const owner = useTaskMove()
  return (
    <button type="button" onClick={() => owner?.sendForReview()}>
      toast send
    </button>
  )
}

function Harness({
  column = "doing",
  allowedMoves = ["to_do", "for_review"],
  movedAt = MOVED_AT,
}: {
  column?: TaskColumn
  allowedMoves?: readonly TaskColumn[]
  movedAt?: string
}) {
  return (
    <TaskMoveProvider
      taskId={TASK_ID}
      column={column}
      movedAt={movedAt}
      allowedMoves={allowedMoves}
    >
      <TaskColumnControl sentBack={false} barred pairMove>
        <p>You&apos;re on it.</p>
      </TaskColumnControl>
      <ToastSend />
    </TaskMoveProvider>
  )
}

const send = () => screen.queryByRole("button", { name: "Send for review" })
const waiting = () => screen.queryByText("Waiting for review")
const trigger = () => screen.queryByRole("combobox", { name: "Move to…" })

describe("TaskMoveProvider", () => {
  it("sends for review at once, toasts Moved with Undo, and shows Waiting for review", async () => {
    const user = userEvent.setup()
    moveTaskAction.mockResolvedValue({
      ok: true,
      data: { movedAt: MOVED_AGAIN },
    })
    const { rerender } = render(<Harness />)

    await user.click(send()!)

    expect(moveTaskAction).toHaveBeenCalledWith({
      taskId: TASK_ID,
      toColumn: "for_review",
      expectedMovedAt: MOVED_AT,
    })
    await waitFor(() =>
      expect(toastUndo).toHaveBeenCalledWith(
        "Moved to For Review.",
        expect.objectContaining({
          action: expect.objectContaining({ label: "Undo" }),
        })
      )
    )
    // The page re-reads after the saved move, as the action's revalidation does.
    rerender(
      <Harness
        column="for_review"
        allowedMoves={["doing"]}
        movedAt={MOVED_AGAIN}
      />
    )
    expect(send()).toBeNull()
    expect(waiting()).toBeInTheDocument()
  })

  it("focuses the Waiting line while the send is still saving", async () => {
    const user = userEvent.setup()
    let settle: (value: unknown) => void = () => {}
    moveTaskAction.mockReturnValue(new Promise((resolve) => (settle = resolve)))
    render(<Harness />)

    await user.click(send()!)

    await waitFor(() => expect(waiting()).toHaveFocus())
    settle({ ok: true, data: { movedAt: MOVED_AGAIN } })
  })

  it("does nothing when the toast's send is tapped after the task was already sent", async () => {
    const user = userEvent.setup()
    render(<Harness column="for_review" allowedMoves={["doing"]} />)

    await user.click(screen.getByRole("button", { name: "toast send" }))

    expect(moveTaskAction).not.toHaveBeenCalled()
    expect(toastError).not.toHaveBeenCalled()
  })

  it("undoes with the version the move returned, says Moved back, and refocuses Send for review", async () => {
    const user = userEvent.setup()
    moveTaskAction.mockResolvedValueOnce({
      ok: true,
      data: { movedAt: MOVED_AGAIN },
    })
    render(<Harness />)
    await user.click(send()!)
    await waitFor(() => expect(toastUndo).toHaveBeenCalled())
    // Undo is tapped seconds later, once the move has finished saving.
    await waitFor(() => expect(send()).not.toHaveAttribute("aria-disabled"))

    moveTaskAction.mockResolvedValueOnce({
      ok: true,
      data: { movedAt: "2026-11-15T01:03:00.000000+00:00" },
    })
    await act(async () => {
      toastUndo.mock.calls[0][1].action.onClick()
    })

    expect(moveTaskAction).toHaveBeenLastCalledWith({
      taskId: TASK_ID,
      toColumn: "doing",
      expectedMovedAt: MOVED_AGAIN,
    })
    await waitFor(() =>
      expect(toastPlain).toHaveBeenCalledWith("Moved back to Doing.")
    )
    await waitFor(() => expect(send()).toHaveFocus())
  })

  it("reads a stale Undo as the undo copy and refreshes", async () => {
    const user = userEvent.setup()
    moveTaskAction.mockResolvedValueOnce({
      ok: true,
      data: { movedAt: MOVED_AGAIN },
    })
    render(<Harness />)
    await user.click(send()!)
    await waitFor(() => expect(toastUndo).toHaveBeenCalled())
    // Undo is tapped seconds later, once the move has finished saving.
    await waitFor(() => expect(send()).not.toHaveAttribute("aria-disabled"))

    moveTaskAction.mockResolvedValueOnce({
      ok: false,
      code: "tasks.stale",
      params: { movedByName: "Ana" },
    })
    await act(async () => {
      toastUndo.mock.calls[0][1].action.onClick()
    })

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Can't undo — Ana moved this card since."
      )
    )
    expect(refresh).toHaveBeenCalled()
  })

  it("keeps focus on Move to… and toasts Moved with Undo for a select move", async () => {
    const user = userEvent.setup()
    moveTaskAction.mockResolvedValue({
      ok: true,
      data: { movedAt: MOVED_AGAIN },
    })
    render(<Harness />)

    await user.click(trigger()!)
    await user.click(await screen.findByRole("option", { name: "To Do" }))

    await waitFor(() =>
      expect(toastUndo).toHaveBeenCalledWith(
        "Moved to To Do.",
        expect.objectContaining({
          action: expect.objectContaining({ label: "Undo" }),
        })
      )
    )
    await waitFor(() => expect(trigger()).toHaveFocus())
  })

  it("rolls a refused move back, toasts the error, refreshes and focuses Send for review", async () => {
    const user = userEvent.setup()
    moveTaskAction.mockResolvedValue({ ok: false, code: "tasks.not_allowed" })
    render(<Harness />)

    await user.click(send()!)

    await waitFor(() => expect(toastError).toHaveBeenCalled())
    expect(refresh).toHaveBeenCalled()
    await waitFor(() => expect(send()).toHaveFocus())
    expect(waiting()).toBeNull()
    expect(toastUndo).not.toHaveBeenCalled()
  })

  it("runs the toast's send with the latest version", async () => {
    const user = userEvent.setup()
    moveTaskAction.mockResolvedValue({
      ok: true,
      data: { movedAt: MOVED_AGAIN },
    })
    const { rerender } = render(<Harness />)
    rerender(<Harness movedAt={MOVED_AGAIN} />)

    await user.click(screen.getByRole("button", { name: "toast send" }))

    expect(moveTaskAction).toHaveBeenCalledWith({
      taskId: TASK_ID,
      toColumn: "for_review",
      expectedMovedAt: MOVED_AGAIN,
    })
  })

  it("offers no Send for review without for_review in allowedMoves, in For Review, or for a non-assignee", () => {
    const { unmount } = render(<Harness allowedMoves={["to_do"]} />)
    expect(send()).toBeNull()
    unmount()

    const second = render(
      <Harness column="for_review" allowedMoves={["doing"]} />
    )
    expect(send()).toBeNull()
    expect(waiting()).toBeInTheDocument()
    second.unmount()

    render(<Harness allowedMoves={[]} />)
    expect(send()).toBeNull()
    expect(waiting()).toBeNull()
    expect(trigger()).toBeNull()
  })

  it("has no axe violations in the Send, Waiting and bare bar states", async () => {
    const states: [TaskColumn, readonly TaskColumn[]][] = [
      ["doing", ["to_do", "for_review"]],
      ["for_review", ["doing"]],
      ["doing", []],
    ]
    for (const [column, allowedMoves] of states) {
      const { container, unmount } = render(
        <Harness column={column} allowedMoves={allowedMoves} />
      )
      const results = await axe.run(container, {
        rules: { "color-contrast": { enabled: false } },
      })
      expect(results.violations).toEqual([])
      unmount()
    }
  })
})
