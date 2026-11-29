"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  type ReactNode,
} from "react"

import { toast } from "@/components/ui/toast"
import { useCommand, type CommandParams } from "@/lib/use-command"

import { moveTaskAction } from "../actions"
import {
  taskErrorMessage,
  undoStaleMessage,
  type TaskErrorCode,
} from "../errors"
import { TASK_COLUMN_LABELS, type TaskColumn } from "../status"
import { TASK_STATUS_ID } from "./task-status-id"

// How long a requested focus move waits for its target to appear, so a much
// later refresh never takes focus.
const FOCUS_WAIT_MS = 5000

/** The elements the owner can put focus on, as the control registers them. */
export type MoveFocusTarget = "send" | "waiting" | "move"

/** Where a focus request lands; `send-or-status` falls back to the status. */
type FocusWanted = "send" | "waiting" | "send-or-status"

type MoveOwner = {
  /** The column the page was read with. */
  column: TaskColumn
  /** The column shown now: the saved one, or the one a move is saving. */
  shownColumn: TaskColumn
  isPending: boolean
  allowedMoves: readonly TaskColumn[]
  /** Send for review is offered: `for_review` is allowed and not shown yet. */
  canSendForReview: boolean
  /** `how: "send"` is the one-tap hand-in, which focuses the Waiting line. */
  move: (toColumn: TaskColumn, how?: "select" | "send") => void
  /** Stable: reads the version and the command from refs at call time. */
  sendForReview: () => void
  /** Focus Send for review once it appears (after I'm on it). */
  focusSendWhenShown: () => void
  /** The control registers each focus target's element here. */
  register: (target: MoveFocusTarget) => (element: HTMLElement | null) => void
}

const TaskMoveContext = createContext<MoveOwner | null>(null)

/** Task detail's move owner, or null outside a `TaskMoveProvider`. */
export function useTaskMove(): MoveOwner | null {
  return useContext(TaskMoveContext)
}

/**
 * The one client owner of every column move on Task detail: the Move to…
 * select, Send for review in the bar and Send for review in the "Added N
 * links." toast share its optimistic column, its version (`moved_at`, which a
 * saved move replaces until the page re-reads) and its one pending command,
 * and all run through the versioned `moveTaskAction` the Board uses. A saved
 * move shows "Moved to <column>." with Undo (5 s), which moves back with the
 * version the move returned; an Undo the database refuses as stale reads
 * `undoStaleMessage`.
 *
 * Focus is requested here and carried out once the command is done and the
 * target is on the page: Send for review's hand-in lands on the Waiting for
 * review line (or, refused, back on Send for review, else the status), and an
 * Undo, or an I'm on it, lands on Send for review.
 */
export function TaskMoveProvider({
  taskId,
  column,
  movedAt,
  allowedMoves,
  children,
}: {
  taskId: string
  column: TaskColumn
  /** The task's `moved_at`, the version a move passes back. */
  movedAt: string
  allowedMoves: readonly TaskColumn[]
  children: ReactNode
}) {
  // The mode decides which stale copy a refusal gets.
  const mode = useRef<"move" | "undo">("move")
  const { isPending, run } = useCommand<TaskErrorCode>({
    errorMessage: (code, params?: CommandParams) =>
      mode.current === "undo" && code === "tasks.stale"
        ? undoStaleMessage(params)
        : taskErrorMessage(code, params),
    thrownCode: "tasks.save_failed",
  })
  const [shownColumn, setShownColumn] = useOptimistic(column)
  // The version the next move passes, per page read: a new `movedAt` prop
  // (after a refresh) wins over what an earlier move returned.
  const [saved, setSaved] = useState({ from: movedAt, movedAt })
  const version = saved.from === movedAt ? saved.movedAt : movedAt

  const targets = useRef<Partial<Record<MoveFocusTarget, HTMLElement>>>({})
  // Read by the effect below after every render; a request is made inside a
  // command or just before the refresh that follows it, so one comes.
  const wanted = useRef<{ to: FocusWanted; at: number } | null>(null)

  const canSendForReview =
    allowedMoves.includes("for_review") && shownColumn !== "for_review"

  // A toast's action fires seconds after it was made, so everything it needs
  // is read from these refs, set after every render, not from its closure.
  const latest = useRef({ run, version, movedAt, canSendForReview })
  useEffect(() => {
    latest.current = { run, version, movedAt, canSendForReview }
  })

  const undoRef = useRef<(to: TaskColumn, movedAt: string) => void>(() => {})
  const doMove = useCallback(
    (
      toColumn: TaskColumn,
      how: "select" | "send" | "undo",
      expectedMovedAt?: string
    ) => {
      const from = shownColumn
      const current = latest.current
      const base = current.movedAt
      current.run(
        () => {
          // Set only once the command starts: a run ignored while another
          // is pending must not change the in-flight command's stale copy.
          mode.current = how === "undo" ? "undo" : "move"
          // The send button leaves at once, so focus goes to the Waiting line
          // as it appears, not after the save.
          if (how === "send") {
            wanted.current = { to: "waiting", at: Date.now() }
          }
          setShownColumn(toColumn)
          return moveTaskAction({
            taskId,
            toColumn,
            expectedMovedAt: expectedMovedAt ?? current.version,
          })
        },
        {
          onSuccess: (result) => {
            setSaved({ from: base, movedAt: result.data.movedAt })
            if (how === "undo") {
              toast(`Moved back to ${TASK_COLUMN_LABELS[toColumn]}.`)
              wanted.current = { to: "send", at: Date.now() }
              return
            }
            const returned = result.data.movedAt
            toast.undo(`Moved to ${TASK_COLUMN_LABELS[toColumn]}.`, {
              action: {
                label: "Undo",
                onClick: () => undoRef.current(from, returned),
              },
            })
          },
          onFailure: () => {
            if (how === "send") {
              wanted.current = { to: "send-or-status", at: Date.now() }
            }
          },
        }
      )
    },
    [shownColumn, setShownColumn, taskId]
  )

  const moveRef = useRef(doMove)
  useEffect(() => {
    moveRef.current = doMove
    undoRef.current = (to, returned) => moveRef.current(to, "undo", returned)
  })

  const move = useCallback(
    (toColumn: TaskColumn, how: "select" | "send" = "select") =>
      doMove(toColumn, how),
    [doMove]
  )
  const sendForReview = useCallback(() => {
    // A toast's action can outlive the offer (already sent from the bar).
    if (!latest.current.canSendForReview) return
    moveRef.current("for_review", "send")
  }, [])
  const focusSendWhenShown = useCallback(() => {
    wanted.current = { to: "send", at: Date.now() }
  }, [])
  const register = useCallback(
    (target: MoveFocusTarget) => (element: HTMLElement | null) => {
      if (element) targets.current[target] = element
      else delete targets.current[target]
    },
    []
  )

  // Carries out a requested focus once the target is on the page: the Waiting
  // line while the send saves, the rest once the command is done. A request
  // older than FOCUS_WAIT_MS is dropped before anything else.
  useEffect(() => {
    const request = wanted.current
    if (request === null) return
    if (Date.now() - request.at > FOCUS_WAIT_MS) {
      wanted.current = null
      return
    }
    if (isPending && request.to !== "waiting") return
    const target =
      request.to === "waiting" ? targets.current.waiting : targets.current.send
    if (target) {
      target.focus()
      wanted.current = null
    } else if (request.to === "send-or-status") {
      document.getElementById(TASK_STATUS_ID)?.focus()
      wanted.current = null
    }
  })

  const owner = useMemo<MoveOwner>(
    () => ({
      column,
      shownColumn,
      isPending,
      allowedMoves,
      canSendForReview,
      move,
      sendForReview,
      focusSendWhenShown,
      register,
    }),
    [
      column,
      shownColumn,
      isPending,
      allowedMoves,
      canSendForReview,
      move,
      sendForReview,
      focusSendWhenShown,
      register,
    ]
  )

  return (
    <TaskMoveContext.Provider value={owner}>
      {children}
    </TaskMoveContext.Provider>
  )
}
