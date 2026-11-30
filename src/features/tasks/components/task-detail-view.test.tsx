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

import type { ReassignOptions } from "../queries/reassign"
import type { TaskDetail } from "../queries/task-detail"
import { TaskDetailView } from "./task-detail-view"

const {
  addDeliverableLinksAction,
  deleteTaskAction,
  handBackSlotAction,
  markDoneAction,
  reassignSlotAction,
  refresh,
  removeDeliverableLinkAction,
  reopenTaskAction,
  replace,
  toastSuccess,
} = vi.hoisted(() => ({
  addDeliverableLinksAction: vi.fn(),
  removeDeliverableLinkAction: vi.fn(),
  deleteTaskAction: vi.fn(),
  handBackSlotAction: vi.fn(),
  markDoneAction: vi.fn(),
  reassignSlotAction: vi.fn(),
  refresh: vi.fn(),
  reopenTaskAction: vi.fn(),
  replace: vi.fn(),
  toastSuccess: vi.fn(),
}))
vi.mock("../actions", () => ({
  addDeliverableLinksAction,
  removeDeliverableLinkAction,
  deleteTaskAction,
  handBackSlotAction,
  markDoneAction,
  moveTaskAction: vi.fn(),
  reassignSlotAction,
  reopenTaskAction,
  respondToSlotAction: vi.fn(),
  sendBackTaskAction: vi.fn(),
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, replace }),
}))
vi.mock("@/lib/env.client", () => ({
  clientEnv: { NEXT_PUBLIC_SITE_URL: "https://pillar.example" },
}))
vi.mock("@/components/ui/toast", () => ({
  toast: { error: vi.fn(), success: toastSuccess },
}))

// jsdom implements neither PointerEvent capture nor scrollIntoView, which
// Radix's Select relies on to open/scroll its portal content.
beforeEach(() => {
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.setPointerCapture ??= () => {}
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

// color-contrast can't be computed in jsdom (it is always "incomplete").
async function axeViolations(node: Element) {
  const results = await axe.run(node, {
    rules: { "color-contrast": { enabled: false } },
  })
  return results.violations
}

const LAYOUT_SLOT = "00000000-0000-4000-8000-000000000031"
const CARTOON_SLOT = "00000000-0000-4000-8000-000000000032"
const WRITER_SLOT = "00000000-0000-4000-8000-000000000033"

const TASK: TaskDetail = {
  id: "00000000-0000-4000-8000-000000000021",
  title: "Lay out the spread",
  description: "Two pages.\nUse the new grid.",
  assignerName: "Sam Editor",
  ownerName: "Layout",
  ownerId: "layout",
  // 23:30 PHT on Saturday, October 31, 2026.
  dueAt: "2026-10-31T15:30:00+00:00",
  referenceUrls: ["https://example.com/brief"],
  doneAt: null,
  column: "doing",
  revisionNote: null,
  slots: [
    {
      id: LAYOUT_SLOT,
      role: "layout_artist",
      memberId: "00000000-0000-4000-8000-000000000001",
      memberName: "Staff Layout Artist",
      initials: "SA",
      state: "awaiting_response",
      reason: null,
      updatedAt: "2026-10-30T02:15:42.000031+00:00",
      links: [],
    },
    {
      id: CARTOON_SLOT,
      role: "cartoonist",
      memberId: "00000000-0000-4000-8000-000000000001",
      memberName: "Staff Layout Artist",
      initials: "SA",
      state: "awaiting_response",
      reason: null,
      updatedAt: "2026-10-30T02:15:42.000032+00:00",
      links: [],
    },
    {
      id: WRITER_SLOT,
      role: "writer",
      memberId: "00000000-0000-4000-8000-000000000002",
      memberName: "Former member",
      initials: "FM",
      state: "needs_reassignment",
      reason: "Exams all week",
      updatedAt: "2026-10-30T02:15:42.000033+00:00",
      links: [],
    },
  ],
  allowedMoves: ["to_do", "for_review"],
  respondableSlotIds: [CARTOON_SLOT],
  handBackSlotIds: [],
  canReview: false,
  canReopen: false,
  canManage: false,
  canReassign: false,
  deliverableAddSlotIds: [],
  deliverableRemoveSlotIds: [],
  canRemoveDeliverables: false,
  updatedAt: "2026-10-30T02:15:42.123456+00:00",
  movedAt: "2026-10-30T02:15:42.000034+00:00",
  roleLabels: {
    writer: "Writer",
    layout_artist: "Layout Artist",
    cartoonist: "Cartoonist",
    photojournalist: "Photojournalist",
    broadcast_journalist: "Broadcast Journalist",
    videojournalist: "Videojournalist",
  },
}

// The picker's members: Staff Writer (one open slot) is the only one on the
// Writers desk.
const REASSIGN_OPTIONS: ReassignOptions = {
  slotMembersByRole: {
    writer: [
      {
        id: "00000000-0000-4000-8000-000000000003",
        name: "Staff Writer",
        openSlots: 1,
      },
    ],
  },
  allMembers: [
    {
      id: "00000000-0000-4000-8000-000000000001",
      name: "Staff Layout Artist",
      openSlots: 2,
    },
    {
      id: "00000000-0000-4000-8000-000000000003",
      name: "Staff Writer",
      openSlots: 1,
    },
  ],
  roleLabels: TASK.roleLabels,
}

function slotRows() {
  // The slot list, the first on the page (the links' list comes after it).
  return within(screen.getAllByRole("list")[0]).getAllByRole("listitem")
}

describe("TaskDetailView", () => {
  it("offers Copy for Messenger to any viewer", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const user = userEvent.setup({ writeToClipboard: false })
    vi.stubGlobal("navigator", { clipboard: { writeText } })
    render(<TaskDetailView task={TASK} />)
    await user.click(screen.getByRole("button", { name: "Copy for Messenger" }))
    expect(writeText).toHaveBeenCalledWith(
      `📌 Lay out the spread — Layout Artist: Staff Layout Artist / Cartoonist: Staff Layout Artist / Writer: needs someone · due Sat, Oct 31, 11:30 PM\nhttps://pillar.example/dashboard/tasks/${TASK.id}\n\nReference\n• example.com: https://example.com/brief`
    )
  })

  it("has no axe violations in the Copy for Messenger and Share pair", async () => {
    vi.stubGlobal("navigator", {
      share: vi.fn(),
      clipboard: { writeText: vi.fn() },
    })
    const { container } = render(<TaskDetailView task={TASK} />)
    await screen.findByRole("button", { name: "Share" })
    expect(await axeViolations(container)).toEqual([])
  })

  it("calls onCopied after a Copy for Messenger that worked, and not for one that failed", async () => {
    const onCopied = vi.fn()
    const user = userEvent.setup({ writeToClipboard: false })
    render(<TaskDetailView task={TASK} onCopied={onCopied} />)

    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error("no")) },
    })
    await user.click(screen.getByRole("button", { name: "Copy for Messenger" }))
    expect(onCopied).not.toHaveBeenCalled()

    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    })
    await user.click(screen.getByRole("button", { name: "Copy for Messenger" }))
    expect(onCopied).toHaveBeenCalledOnce()
  })

  it("shows the owner label, title, due chip in PHT, column, description and reference link in the mock's order", () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-10-01T00:00:00Z"))
    render(<TaskDetailView task={TASK} />)

    expect(
      screen.getByRole("heading", { level: 1, name: "Lay out the spread" })
    ).toHaveClass("font-heading")
    expect(screen.getByText("Doing")).toBeInTheDocument()
    const owner = screen.getByText("Layout")
    expect(owner).toHaveAttribute("data-owner", "layout")
    expect(owner).toHaveTextContent("Owner: Layout")
    const due = screen.getByText("Sat, Oct 31, 2026 at 11:30 PM")
    expect(due.closest("p")).toHaveAttribute("data-due", "open")
    const link = screen.getByRole("link", {
      name: /^example\.com\s*\(opens in a new tab\)$/,
    })
    expect(link).toHaveAttribute("href", "https://example.com/brief")
    expect(link).toHaveAttribute("target", "_blank")
    expect(screen.getByText(/Two pages\./)).toHaveClass("whitespace-pre-line")
    const order = [
      screen.getByRole("link", { name: /What's mine/ }),
      owner,
      screen.getByRole("heading", { level: 1 }),
      due,
      screen.getByText(/Two pages\./),
      screen.getByRole("heading", { level: 2, name: "Role slots" }),
      screen.getByRole("heading", { level: 2, name: "Reference links" }),
      screen.getByRole("button", { name: "Add to Google Calendar" }),
      screen.getByRole("button", { name: "Copy for Messenger" }),
    ]
    order.slice(1).forEach((node, i) => {
      expect(
        order[i].compareDocumentPosition(node) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).not.toBe(0)
    })
    expect(
      screen.getByRole("button", { name: "Add to Google Calendar" })
    ).toHaveAttribute("data-variant", "outline")
  })

  it("links back to the view it came from, labelled by the page", () => {
    render(
      <TaskDetailView
        task={TASK}
        returnLink={{
          href: "/dashboard?view=board&owner=layout&column=doing&focus=x",
          label: "Board",
        }}
      />
    )

    const back = screen.getByRole("link", { name: /Board/ })
    expect(back).toHaveAttribute(
      "href",
      "/dashboard?view=board&owner=layout&column=doing&focus=x"
    )
    expect(back).toHaveTextContent("‹ Board")
  })

  it("marks an overdue task's due chip", () => {
    render(<TaskDetailView task={{ ...TASK, dueAt: "2020-01-01T00:00:00Z" }} />)
    expect(screen.getByText(/^Overdue ·/).closest("p")).toHaveAttribute(
      "data-due",
      "overdue"
    )
  })

  it("shows one row per slot with its role, member and state badge, and a reason only when there is one", () => {
    render(<TaskDetailView task={TASK} />)

    const rows = slotRows()
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent("Layout Artist")
    expect(rows[0]).toHaveTextContent("Staff Layout Artist")
    expect(
      within(rows[0]).getByRole("img", { name: "Status: Awaiting response" })
    ).toBeInTheDocument()
    expect(rows[2]).toHaveTextContent("Former member")
    expect(
      within(rows[2]).getByRole("img", { name: "Status: Needs reassignment" })
    ).toBeInTheDocument()
    expect(
      within(rows[2]).getByText("Reason: Exams all week")
    ).toBeInTheDocument()
    expect(within(rows[0]).queryByText(/^Reason:/)).toBeNull()
  })

  it.each([
    [
      "awaiting_response",
      "Awaiting response",
      "neutral",
      "bg-status-neutral-tint",
    ],
    ["on_it", "On it", "none", null],
    [
      "needs_reassignment",
      "Needs reassignment",
      "attention",
      "bg-status-attention-tint",
    ],
  ] as const)(
    "shows a %s slot's badge as %j in the %s family",
    (state, label, family, tint) => {
      render(
        <TaskDetailView
          task={{ ...TASK, slots: [{ ...TASK.slots[0], state }] }}
        />
      )

      const badge = within(slotRows()[0]).getByRole("img", {
        name: `Status: ${label}`,
      })
      expect(badge).toHaveTextContent(label)
      expect(badge).toHaveAttribute("data-family", family)
      if (tint) {
        expect(badge).toHaveClass(tint)
      } else {
        expect(badge.className).not.toMatch(/\bbg-/)
      }
    }
  )

  it("makes each slot row a focus target, for when its respond buttons go away", () => {
    render(<TaskDetailView task={TASK} />)

    const [layout] = slotRows()
    expect(layout).toHaveAttribute("id", `slot-${LAYOUT_SLOT}`)
    expect(layout).toHaveAttribute("tabindex", "-1")
  })

  it("puts a viewer's one open slot's response buttons in the action bar, and no bar for none", () => {
    const { rerender } = render(<TaskDetailView task={TASK} />)

    const bars = document.querySelectorAll("[data-action-bar]")
    expect(bars).toHaveLength(1)
    const bar = bars[0] as HTMLElement
    expect(
      within(bar).getByRole("button", { name: /^I'm on it/ })
    ).toHaveAttribute("data-variant", "default")
    expect(
      within(bar).getByRole("button", { name: /^Can't take this/ })
    ).toBeInTheDocument()
    expect(within(bar).getByRole("combobox", { name: "Move to…" })).toBeTruthy()
    expect(within(slotRows()[1]).queryByRole("button")).toBeNull()

    rerender(
      <TaskDetailView
        task={{ ...TASK, respondableSlotIds: [], handBackSlotIds: [] }}
      />
    )
    expect(document.querySelector("[data-action-bar]")).toBeNull()
  })

  it("fixes the bar only under the tabbar-fixed variant, so a short phone keeps it in place", () => {
    render(<TaskDetailView task={TASK} />)

    const bar = document.querySelector<HTMLElement>("[data-action-bar]")!
    const classes = bar.className.split(/\s+/)
    expect(classes).toContain("tabbar-fixed:fixed")
    expect(classes).toContain("tabbar-fixed:bottom-0")
    // Never fixed, sticky or absolute without the variant (below 480px tall,
    // and from md, it flows after the status row).
    expect(
      classes.filter((c) => /^(fixed|sticky|absolute|bottom-0)$/.test(c))
    ).toEqual([])
  })

  it("shows You're on it. above Hand back and Move to… in the bar for an on-it slot", () => {
    render(
      <TaskDetailView
        task={{
          ...TASK,
          respondableSlotIds: [],
          handBackSlotIds: [CARTOON_SLOT],
        }}
      />
    )

    const bar = document.querySelector<HTMLElement>("[data-action-bar]")!
    expect(within(bar).getByText("You're on it.")).toBeInTheDocument()
    expect(
      within(bar).getByRole("button", { name: /^Hand back/ })
    ).toBeInTheDocument()
    expect(within(bar).getByRole("combobox", { name: "Move to…" })).toBeTruthy()
  })

  it("orders the bar You're on it., Send for review (primary), Move to…, Hand back for an on-it assignee in Doing", async () => {
    render(
      <TaskDetailView
        task={{
          ...TASK,
          column: "doing",
          allowedMoves: ["to_do", "for_review"],
          respondableSlotIds: [],
          handBackSlotIds: [CARTOON_SLOT],
        }}
      />
    )

    const bar = document.querySelector<HTMLElement>("[data-action-bar]")!
    const sendButton = within(bar).getByRole("button", {
      name: "Send for review",
    })
    expect(sendButton).toHaveAttribute("data-variant", "default")
    expect(sendButton).toHaveClass("col-span-2")
    const order = [
      within(bar).getByText("You're on it."),
      sendButton,
      within(bar).getByRole("combobox", { name: "Move to…" }),
      within(bar).getByRole("button", { name: /^Hand back/ }),
    ]
    for (const [index, element] of order.entries()) {
      const next = order[index + 1]
      if (next) {
        expect(
          element.compareDocumentPosition(next) &
            Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy()
      }
    }
    expect(
      (await axe.run(bar, { rules: { "color-contrast": { enabled: false } } }))
        .violations
    ).toEqual([])
  })

  it("keeps two open slots' actions inline in their rows, with no bar", () => {
    render(
      <TaskDetailView
        task={{
          ...TASK,
          respondableSlotIds: [LAYOUT_SLOT],
          handBackSlotIds: [CARTOON_SLOT],
        }}
      />
    )

    expect(document.querySelector("[data-action-bar]")).toBeNull()
    const [layout, cartoon] = slotRows()
    expect(
      within(layout).getByRole("button", { name: /^I'm on it/ })
    ).toBeInTheDocument()
    expect(
      within(cartoon).getByRole("button", { name: /^Hand back/ })
    ).toBeInTheDocument()
  })

  it("offers respond buttons only for the slot task_capabilities lists, even for the same member", () => {
    render(<TaskDetailView task={TASK} />)

    const [layout, cartoon, writer] = slotRows()
    for (const row of [layout, cartoon, writer]) {
      expect(within(row).queryByRole("button")).toBeNull()
    }
    const bar = document.querySelector<HTMLElement>("[data-action-bar]")!
    expect(
      within(bar).getByRole("button", { name: /^I'm on it.*Cartoonist/ })
    ).toBeInTheDocument()
    expect(
      within(bar).getByRole("button", { name: /^Can't take this.*Cartoonist/ })
    ).toBeInTheDocument()
  })

  it("offers Google Calendar with the event prefilled and the link back", async () => {
    const user = userEvent.setup()
    render(<TaskDetailView task={TASK} />)

    await user.click(
      screen.getByRole("button", { name: "Add to Google Calendar" })
    )
    const href =
      screen
        .getByRole("menuitem", { name: /Open in Google Calendar/ })
        .getAttribute("href") ?? ""
    expect(href).toContain("text=Due%3A%20Lay%20out%20the%20spread")
    expect(href).toContain("dates=20261031T153000Z/20261031T154500Z")
    expect(decodeURIComponent(href)).toContain(
      `https://pillar.example/dashboard/tasks/${TASK.id}`
    )
  })

  it("lists exactly the allowed moves", async () => {
    const user = userEvent.setup()
    render(<TaskDetailView task={TASK} />)

    await user.click(screen.getByRole("combobox", { name: "Move to…" }))

    expect(
      within(await screen.findByRole("listbox"))
        .getAllByRole("option")
        .map((option) => option.textContent)
    ).toEqual(["To Do", "For Review"])
  })

  it("offers Hand back beside the move control only for slots in handBackSlotIds", () => {
    render(
      <TaskDetailView
        task={{
          ...TASK,
          respondableSlotIds: [],
          handBackSlotIds: [LAYOUT_SLOT],
        }}
      />
    )

    const button = screen.getByRole("button", { name: /^Hand back/ })
    expect(button).toHaveAccessibleName(/Hand back.*Layout Artist/)
    expect(button).toHaveAttribute("data-variant", "outline")
    expect(
      screen.getByText(
        "Can't take this? Hand it back — Sam Editor will reassign it."
      )
    ).toBeInTheDocument()
  })

  it("sends the id of the slot whose Hand back was used", async () => {
    const user = userEvent.setup()
    handBackSlotAction.mockResolvedValue({
      ok: true,
      data: { state: "needs_reassignment" },
    })
    render(
      <TaskDetailView
        task={{
          ...TASK,
          respondableSlotIds: [],
          handBackSlotIds: [LAYOUT_SLOT, CARTOON_SLOT],
        }}
      />
    )

    await user.click(
      screen.getByRole("button", { name: /^Hand back.*Cartoonist/ })
    )
    await user.click(screen.getByRole("button", { name: "Hand it back" }))

    expect(handBackSlotAction).toHaveBeenCalledExactlyOnceWith({
      slotId: CARTOON_SLOT,
      reason: "",
    })
    expect(
      screen.getAllByText(
        "Can't take this? Hand it back — Sam Editor will reassign it."
      )
    ).toHaveLength(1)
  })

  it("renders the page's first-run hint just above Role slots, and nothing without one", () => {
    const { rerender } = render(
      <TaskDetailView task={TASK} firstRunHint={<p>first-run hint</p>} />
    )

    const hint = screen.getByText("first-run hint")
    const slots = screen.getByRole("heading", { name: "Role slots" })
    expect(
      hint.compareDocumentPosition(slots) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()

    rerender(<TaskDetailView task={TASK} />)
    expect(screen.queryByText("first-run hint")).toBeNull()
  })

  it("shows no Hand back when nothing may be handed back", () => {
    render(<TaskDetailView task={TASK} />)

    expect(screen.queryByRole("button", { name: /^Hand back/ })).toBeNull()
  })

  it("offers no move control and no respond buttons when task_capabilities allows nothing", () => {
    render(
      <TaskDetailView
        task={{
          ...TASK,
          allowedMoves: [],
          respondableSlotIds: [],
          handBackSlotIds: [],
        }}
      />
    )

    expect(screen.queryByRole("combobox")).toBeNull()
    // Only the calendar menu and Copy for Messenger remain: neither is a move or a response.
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Add to Google Calendar",
      "Copy for Messenger",
    ])
  })

  it("shows a sent-back task's revision note under the status, with the approver's name and the PHT date, and the status reads \"Sent back\"", () => {
    render(
      <TaskDetailView
        task={{
          ...TASK,
          revisionNote: {
            text: "Fix the captions.\nAnd the byline.",
            byName: "Head Layout Artist",
            // 00:30 PHT on Sunday, November 1, 2026.
            at: "2026-10-31T16:30:00+00:00",
          },
          // Not a state the database produces together (a sent-back task is
          // in Doing, with nothing to review): here only to pin the order.
          canReview: true,
          respondableSlotIds: [],
          handBackSlotIds: [LAYOUT_SLOT],
        }}
      />
    )

    const status = document.getElementById("task-status")
    expect(status).toHaveTextContent("Status: Sent back")
    const note = screen.getByText(/Fix the captions\./)
    expect(note).toHaveClass("whitespace-pre-line")
    const block = note.parentElement!
    expect(block).toHaveClass(
      "bg-status-attention-tint",
      "border-l-[3px]",
      "border-status-attention",
      "rounded-r-lg"
    )
    const byline = within(block).getByText(/Head Layout Artist/)
    expect(byline).toHaveClass("text-muted-foreground")
    expect(byline).toHaveTextContent(
      "Sent back by Head Layout Artist · Sun, Nov 1, 2026"
    )
    expect(within(byline).getByText("Sent back by")).toHaveClass("sr-only")
    // Under the status and the viewer's actions, before the review buttons.
    const follows = (a: Node, b: Node) =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    const markDone = screen.getByRole("button", { name: "Mark done" })
    const handBack = screen.getByRole("button", { name: /^Hand back/ })
    expect(follows(status!, block)).toBe(true)
    expect(follows(status!, handBack)).toBe(true)
    expect(follows(block, markDone)).toBe(true)
  })

  it("shows no revision note, and the column as the status, when the task isn't sent back", () => {
    render(<TaskDetailView task={TASK} />)

    expect(document.getElementById("task-status")).toHaveTextContent(
      "Status: Doing"
    )
    expect(screen.queryByText(/Sent back by/)).toBeNull()
  })

  it("offers Mark done and Send back with note only when canReview, and Reopen only when canReopen", () => {
    const { rerender } = render(<TaskDetailView task={TASK} />)
    expect(screen.queryByRole("button", { name: "Mark done" })).toBeNull()
    expect(
      screen.queryByRole("button", { name: "Send back with note" })
    ).toBeNull()
    expect(screen.queryByRole("button", { name: "Reopen" })).toBeNull()

    rerender(
      <TaskDetailView
        task={{ ...TASK, column: "for_review", canReview: true }}
      />
    )
    expect(
      screen.getByRole("button", { name: "Mark done" })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Send back with note" })
    ).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Reopen" })).toBeNull()

    rerender(
      <TaskDetailView
        task={{ ...TASK, column: "done", allowedMoves: [], canReopen: true }}
      />
    )
    expect(screen.queryByRole("button", { name: "Mark done" })).toBeNull()
    expect(screen.getByRole("button", { name: "Reopen" })).toBeInTheDocument()
  })

  // TaskReview's focus target and the status element share one id; a
  // mismatch would leave focus on the page after a save.
  it("puts focus on the status after Mark done", async () => {
    const user = userEvent.setup()
    markDoneAction.mockResolvedValue({ ok: true, data: { column: "done" } })
    render(
      <TaskDetailView
        task={{ ...TASK, column: "for_review", canReview: true }}
      />
    )

    await user.click(screen.getByRole("button", { name: "Mark done" }))

    await waitFor(() =>
      expect(document.getElementById("task-status")).toHaveFocus()
    )
    expect(markDoneAction).toHaveBeenCalledWith({ taskId: TASK.id })
  })

  it("puts focus on the status after Reopen", async () => {
    const user = userEvent.setup()
    reopenTaskAction.mockResolvedValue({ ok: true, data: { column: "doing" } })
    render(
      <TaskDetailView
        task={{ ...TASK, column: "done", allowedMoves: [], canReopen: true }}
      />
    )

    await user.click(screen.getByRole("button", { name: "Reopen" }))

    await waitFor(() =>
      expect(document.getElementById("task-status")).toHaveFocus()
    )
    expect(reopenTaskAction).toHaveBeenCalledWith({ taskId: TASK.id })
  })

  // TaskManage's focus target and the status element share one id too.
  it("puts focus on the status when a refresh after a refused Delete takes the row away", async () => {
    const user = userEvent.setup()
    deleteTaskAction.mockResolvedValue({
      ok: false,
      code: "tasks.not_approver",
    })
    const { rerender } = render(
      <TaskDetailView task={{ ...TASK, canManage: true }} />
    )

    await user.click(screen.getByRole("button", { name: "Delete" }))
    await user.click(screen.getByRole("button", { name: "Delete" }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Delete" })).toHaveFocus()
    )

    // The refresh shows the caller is no longer the approver.
    rerender(<TaskDetailView task={{ ...TASK, canManage: false }} />)
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull()
    expect(document.getElementById("task-status")).toHaveFocus()
  })

  it("offers Delete only when canManage, in its own row after the review buttons", () => {
    const { rerender } = render(<TaskDetailView task={TASK} />)
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull()

    rerender(
      <TaskDetailView
        task={{
          ...TASK,
          column: "for_review",
          canReview: true,
          canManage: true,
        }}
      />
    )
    const markDone = screen.getByRole("button", { name: "Mark done" })
    const remove = screen.getByRole("button", { name: "Delete" })
    expect(
      markDone.compareDocumentPosition(remove) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    expect(markDone.parentElement?.parentElement).not.toBe(
      remove.parentElement?.parentElement
    )
  })

  it("offers Edit before Delete, both only when canManage", () => {
    const { rerender } = render(<TaskDetailView task={TASK} />)
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull()

    rerender(<TaskDetailView task={{ ...TASK, canManage: true }} />)

    const edit = screen.getByRole("link", { name: "Edit" })
    expect(edit).toHaveAttribute("href", `/admin/tasks/${TASK.id}/edit`)
    expect(
      edit.compareDocumentPosition(
        screen.getByRole("button", { name: "Delete" })
      ) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it("deletes with the task's id and its version as read, then goes to /admin/tasks", async () => {
    const user = userEvent.setup()
    deleteTaskAction.mockResolvedValue({ ok: true, data: { taskId: TASK.id } })
    render(<TaskDetailView task={{ ...TASK, canManage: true }} />)

    await user.click(screen.getByRole("button", { name: "Delete" }))
    expect(screen.getByRole("alertdialog")).toHaveAccessibleName(
      'Delete "Lay out the spread"?'
    )
    await user.click(screen.getByRole("button", { name: "Delete" }))

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/admin/tasks?notice=task-deleted")
    )
    expect(deleteTaskAction).toHaveBeenCalledExactlyOnceWith({
      taskId: TASK.id,
      expectedUpdatedAt: "2026-10-30T02:15:42.123456+00:00",
    })
  })

  // jsdom drops the space before an sr-only label ("Reassign(Writer)"), so
  // the names are matched with an optional space.
  it("offers Reassign on every slot only when canReassign, named for each slot's role", () => {
    const { rerender } = render(
      <TaskDetailView task={TASK} reassignOptions={REASSIGN_OPTIONS} />
    )
    expect(screen.queryByRole("button", { name: /^Reassign/ })).toBeNull()

    rerender(
      <TaskDetailView
        task={{ ...TASK, canReassign: true }}
        reassignOptions={REASSIGN_OPTIONS}
      />
    )

    const rows = slotRows()
    expect(
      rows.map(
        (row) =>
          within(row).getAllByRole("button", { name: /^Reassign/ }).length
      )
    ).toEqual([1, 1, 1])
    expect(
      within(rows[0]).getByRole("button", {
        name: /^Reassign\s?\(Layout Artist\)$/,
      })
    ).toHaveAttribute("data-variant", "outline")
    expect(
      within(rows[1]).getByRole("button", {
        name: /^Reassign\s?\(Cartoonist\)$/,
      })
    ).toBeInTheDocument()
    expect(
      within(rows[2]).getByRole("button", { name: /^Reassign\s?\(Writer\)$/ })
    ).toBeInTheDocument()
  })

  it("offers no Reassign without the picker's members", () => {
    render(<TaskDetailView task={{ ...TASK, canReassign: true }} />)

    expect(screen.queryByRole("button", { name: /^Reassign/ })).toBeNull()
  })

  it("opens the picker for the slot whose Reassign was used, and reassigns it with that slot's version", async () => {
    const user = userEvent.setup()
    reassignSlotAction.mockResolvedValue({
      ok: true,
      data: { slotId: WRITER_SLOT },
    })
    render(
      <TaskDetailView
        task={{ ...TASK, canReassign: true }}
        reassignOptions={REASSIGN_OPTIONS}
      />
    )

    // jsdom drops the space before the sr-only role ("Reassign(Writer)").
    await user.click(
      screen.getByRole("button", { name: /^Reassign\s?\(Writer\)$/ })
    )
    const dialog = screen.getByRole("dialog")
    expect(dialog).toHaveAccessibleName("Reassign Writer")
    expect(dialog).toHaveAccessibleDescription(
      "Former member · Needs reassignment"
    )
    await user.click(
      within(dialog).getByRole("radio", { name: "Staff Writer · 1 active" })
    )
    await user.click(within(dialog).getByRole("button", { name: "Reassign" }))

    await waitFor(() =>
      expect(reassignSlotAction).toHaveBeenCalledExactlyOnceWith({
        slotId: WRITER_SLOT,
        memberId: "00000000-0000-4000-8000-000000000003",
        expectedUpdatedAt: "2026-10-30T02:15:42.000033+00:00",
      })
    )
  })

  it("reassigns a slot end to end: its member marked current in the picker, the toast's Copy for Messenger for the whole task with that slot reassigned, and focus kept on its row when Reassign goes", async () => {
    const user = userEvent.setup()
    reassignSlotAction.mockResolvedValue({
      ok: true,
      data: { slotId: LAYOUT_SLOT },
    })
    const reassignable = { ...TASK, canReassign: true }
    const { rerender } = render(
      <TaskDetailView task={reassignable} reassignOptions={REASSIGN_OPTIONS} />
    )

    const layoutReassign = () =>
      screen.getByRole("button", { name: /^Reassign\s?\(Layout Artist\)$/ })
    await user.click(layoutReassign())
    const dialog = screen.getByRole("dialog")
    // No one is on the Layout desk here, so the picker lists everyone; the
    // slot's own member is in it.
    expect(
      within(dialog).getByRole("radio", {
        name: "Staff Layout Artist · 2 active (current)",
      })
    ).toBeInTheDocument()
    await user.click(
      within(dialog).getByRole("radio", { name: "Staff Writer · 1 active" })
    )
    await user.click(within(dialog).getByRole("button", { name: "Reassign" }))

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(reassignSlotAction).toHaveBeenCalledExactlyOnceWith({
      slotId: LAYOUT_SLOT,
      memberId: "00000000-0000-4000-8000-000000000003",
      expectedUpdatedAt: "2026-10-30T02:15:42.000031+00:00",
    })
    expect(toastSuccess).toHaveBeenCalledExactlyOnceWith(
      "Reassigned to Staff Writer.",
      { action: expect.objectContaining({ label: "Copy for Messenger" }) }
    )

    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal("navigator", { clipboard: { writeText } })
    await toastSuccess.mock.calls[0][1].action.onClick()
    // The task's title, every slot as it now stands, the due date in
    // PHT, the task's own link, and its saved reference links.
    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      `📌 Lay out the spread — Layout Artist: Staff Writer / Cartoonist: Staff Layout Artist / Writer: needs someone · due Sat, Oct 31, 11:30 PM\nhttps://pillar.example/dashboard/tasks/${TASK.id}\n\nReference\n• example.com: https://example.com/brief`
    )

    await waitFor(() => expect(layoutReassign()).toHaveFocus())
    // A refresh shows the task can't be reassigned any more.
    rerender(
      <TaskDetailView
        task={{ ...reassignable, canReassign: false }}
        reassignOptions={REASSIGN_OPTIONS}
      />
    )
    expect(screen.queryByRole("button", { name: /^Reassign/ })).toBeNull()
    expect(document.getElementById(`slot-${LAYOUT_SLOT}`)).toHaveFocus()
  })

  describe("deliverable links", () => {
    const CANVA_LINK = {
      id: "00000000-0000-4000-8000-0000000000a1",
      url: "https://www.canva.com/design/DAF1/edit",
      addedByName: null,
    }
    const DOCS_LINK = {
      id: "00000000-0000-4000-8000-0000000000a2",
      url: "https://docs.google.com/document/d/1Mn/edit",
      addedByName: "Paolo",
    }
    // Two Layout Artist-style slots would also merge in Messenger; here the
    // Layout slot and the Writer slot each hold links.
    const withLinks: TaskDetail = {
      ...TASK,
      slots: TASK.slots.map((slot) =>
        slot.id === LAYOUT_SLOT
          ? { ...slot, state: "on_it", links: [CANVA_LINK] }
          : slot.id === WRITER_SLOT
            ? { ...slot, links: [DOCS_LINK] }
            : slot
      ),
    }
    const slotRow = (id: string) => document.getElementById(`slot-${id}`)!

    it("lists each slot's links in its row, after the name line, and nothing for an empty slot", () => {
      render(<TaskDetailView task={withLinks} />)

      expect(
        within(slotRow(LAYOUT_SLOT)).getByRole("link", { name: /^Canva/ })
      ).toBeInTheDocument()
      expect(
        within(slotRow(WRITER_SLOT)).getByText("added by Paolo")
      ).toBeVisible()
      expect(within(slotRow(CARTOON_SLOT)).queryByRole("link")).toBeNull()
      expect(
        within(slotRow(CARTOON_SLOT)).queryByText(/Add the link/)
      ).toBeNull()
    })

    it("offers + Add a link, the hint and remove buttons only from the capability ids", () => {
      render(
        <TaskDetailView
          task={{
            ...withLinks,
            deliverableAddSlotIds: [CARTOON_SLOT],
            deliverableRemoveSlotIds: [LAYOUT_SLOT],
          }}
        />
      )

      expect(
        within(slotRow(CARTOON_SLOT)).getByRole("button", {
          name: "Add a link for Cartoonist",
        })
      ).toBeInTheDocument()
      expect(
        within(slotRow(CARTOON_SLOT)).getByText(
          "Add the link to your work here when it's ready."
        )
      ).toBeInTheDocument()
      expect(
        within(slotRow(LAYOUT_SLOT)).getByRole("button", {
          name: "Remove Canva link 1 from Layout Artist",
        })
      ).toBeInTheDocument()
      // The writer's slot isn't in either list.
      expect(within(slotRow(WRITER_SLOT)).queryByRole("button")).toBeNull()
      // Layout is at the edge but not in the add ids: a full slot.
      expect(
        within(slotRow(LAYOUT_SLOT)).getByText("5 of 5 links")
      ).toBeInTheDocument()
    })

    it("offers the approver a remove button on every link of the task", () => {
      render(
        <TaskDetailView task={{ ...withLinks, canRemoveDeliverables: true }} />
      )

      expect(
        screen.getAllByRole("button", { name: /^Remove .* link \d from / })
      ).toHaveLength(2)
    })

    it("copies every deliverable link under its role after Reference", async () => {
      const writeText = vi.fn().mockResolvedValue(undefined)
      const user = userEvent.setup({ writeToClipboard: false })
      vi.stubGlobal("navigator", { clipboard: { writeText } })
      render(<TaskDetailView task={withLinks} />)

      await user.click(
        screen.getByRole("button", { name: "Copy for Messenger" })
      )

      expect(writeText).toHaveBeenCalledWith(
        `📌 Lay out the spread — Layout Artist: Staff Layout Artist / Cartoonist: Staff Layout Artist / Writer: needs someone · due Sat, Oct 31, 11:30 PM\nhttps://pillar.example/dashboard/tasks/${TASK.id}\n\nReference\n• example.com: https://example.com/brief\n\nLayout Artist\n• Canva: https://www.canva.com/design/DAF1/edit\n\nWriter\n• Google Docs: https://docs.google.com/document/d/1Mn/edit`
      )
    })

    it("carries every deliverable link into Reassign's Messenger text, whichever slot is reassigned", async () => {
      const user = userEvent.setup()
      reassignSlotAction.mockResolvedValue({
        ok: true,
        data: { slotId: CARTOON_SLOT },
      })
      render(
        <TaskDetailView
          task={{ ...withLinks, canReassign: true }}
          reassignOptions={REASSIGN_OPTIONS}
        />
      )

      await user.click(
        screen.getByRole("button", { name: /^Reassign\s?\(Cartoonist\)$/ })
      )
      const dialog = screen.getByRole("dialog")
      await user.click(
        within(dialog).getByRole("radio", { name: "Staff Writer · 1 active" })
      )
      await user.click(within(dialog).getByRole("button", { name: "Reassign" }))
      await waitFor(() => expect(toastSuccess).toHaveBeenCalled())

      const writeText = vi.fn().mockResolvedValue(undefined)
      vi.stubGlobal("navigator", { clipboard: { writeText } })
      await toastSuccess.mock.calls[0][1].action.onClick()
      expect(writeText).toHaveBeenCalledExactlyOnceWith(
        `📌 Lay out the spread — Layout Artist: Staff Layout Artist / Cartoonist: Staff Writer / Writer: needs someone · due Sat, Oct 31, 11:30 PM\nhttps://pillar.example/dashboard/tasks/${TASK.id}\n\nReference\n• example.com: https://example.com/brief\n\nLayout Artist\n• Canva: https://www.canva.com/design/DAF1/edit\n\nWriter\n• Google Docs: https://docs.google.com/document/d/1Mn/edit`
      )
    })

    it("makes the page heading a focus target", () => {
      render(<TaskDetailView task={TASK} />)

      const heading = screen.getByRole("heading", { level: 1 })
      expect(heading).toHaveAttribute("id", "task-heading")
      expect(heading).toHaveAttribute("tabindex", "-1")
    })

    it("has no axe violations with links, remove buttons and an open field", async () => {
      const user = userEvent.setup()
      const { container } = render(
        <TaskDetailView
          task={{
            ...withLinks,
            deliverableAddSlotIds: [CARTOON_SLOT],
            deliverableRemoveSlotIds: [CARTOON_SLOT],
            canRemoveDeliverables: true,
          }}
        />
      )
      await user.click(
        screen.getByRole("button", { name: "Add a link for Cartoonist" })
      )

      expect(await axeViolations(container)).toEqual([])
    })
  })

  it("omits the reference links section and the description when they're empty", () => {
    render(
      <TaskDetailView
        task={{ ...TASK, referenceUrls: [], description: null }}
      />
    )

    expect(screen.queryByText("Reference links")).toBeNull()
    expect(screen.queryByText(/Two pages\./)).toBeNull()
  })

  it("lists every link as a row: the site's name is the link, the whole address sits outside it, once", () => {
    const urls = [
      "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp",
      "https://www.canva.com/design/DAF123/edit",
      "https://example.org/some/long/path/that/keeps/going/and/going.html",
    ]
    render(<TaskDetailView task={{ ...TASK, referenceUrls: urls }} />)

    const section = screen.getByRole("heading", {
      level: 2,
      name: "Reference links",
    }).nextElementSibling as HTMLElement
    const rows = within(section).getAllByRole("listitem")
    expect(rows).toHaveLength(3)
    const names = ["Google Drive", "Canva", "example.org"]
    rows.forEach((row, i) => {
      const link = within(row).getByRole("link", {
        name: new RegExp(`^${names[i]}\\s*\\(opens in a new tab\\)$`),
      })
      expect(link).toHaveAttribute("href", urls[i])
      // The address is outside the link, and whole in the row's text.
      expect(link).not.toHaveTextContent(urls[i])
      expect(row.textContent).toContain(urls[i])
      expect(row.querySelector("[title]")).toBeNull()
    })
  })

  it("shows an unsafe stored link as plain text", () => {
    render(
      <TaskDetailView
        task={{ ...TASK, referenceUrls: ["javascript:alert(1)"] }}
      />
    )

    // Only the return link: the stored URL isn't one.
    expect(screen.getAllByRole("link")).toHaveLength(1)
    expect(screen.getByText("javascript:alert(1)")).toBeInTheDocument()
  })

  it("fills a Done task's chip with the date it was marked done, or plain Done without one", () => {
    const { rerender } = render(
      <TaskDetailView
        task={{
          ...TASK,
          column: "done",
          // 09:00 PHT on Sunday, November 1, 2026.
          doneAt: "2026-11-01T01:00:00+00:00",
        }}
      />
    )

    const chip = document.querySelector("[data-due]")!
    expect(chip).toHaveAttribute("data-due", "done")
    expect(chip).toHaveClass("bg-positive-strong", "text-white")
    expect(chip).toHaveTextContent("Done Nov 1")
    expect(chip.querySelector("time")).toHaveAttribute(
      "datetime",
      "2026-11-01T01:00:00+00:00"
    )

    rerender(<TaskDetailView task={{ ...TASK, column: "done" }} />)
    expect(document.querySelector("[data-due]")).toHaveTextContent(/^Done\s*$/)
    expect(document.querySelector("time")).toBeNull()
  })

  it("has no axe violations in the on-it action bar with the Hand back form open", async () => {
    const user = userEvent.setup()
    const { container } = render(
      <TaskDetailView
        task={{
          ...TASK,
          respondableSlotIds: [],
          handBackSlotIds: [CARTOON_SLOT],
        }}
      />
    )

    await user.click(screen.getByRole("button", { name: /^Hand back/ }))
    expect(
      await screen.findByLabelText("Reason (optional)")
    ).toBeInTheDocument()
    expect(await axeViolations(container)).toEqual([])
  })

  it("has no axe violations", async () => {
    const { container } = render(<TaskDetailView task={TASK} />)
    expect(await axeViolations(container)).toEqual([])
  })

  it("has no axe violations with a revision note, the review buttons, Delete and Reassign", async () => {
    const { container } = render(
      <TaskDetailView
        reassignOptions={REASSIGN_OPTIONS}
        task={{
          ...TASK,
          column: "for_review",
          canReview: true,
          canManage: true,
          canReassign: true,
          revisionNote: {
            text: "Fix the captions.",
            byName: "Head Layout Artist",
            at: "2026-10-31T16:30:00+00:00",
          },
        }}
      />
    )
    expect(await axeViolations(container)).toEqual([])
  })
})
