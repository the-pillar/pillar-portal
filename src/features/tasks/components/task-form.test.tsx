// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import axe from "axe-core"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { TaskEdit } from "../queries/task-edit"
import type { TaskFormOptions } from "../queries/task-form"
import { taskEditKey } from "../task-edit-key"
import { TaskForm } from "./task-form"

const {
  createTaskAction,
  updateTaskAction,
  push,
  refresh,
  toastSuccess,
  toastError,
  toastNotice,
} = vi.hoisted(() => ({
  createTaskAction: vi.fn(),
  updateTaskAction: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastNotice: vi.fn(),
}))

vi.mock("../actions", () => ({ createTaskAction, updateTaskAction }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh }),
}))
vi.mock("@/components/ui/toast", () => ({
  toast: Object.assign(vi.fn(), {
    success: toastSuccess,
    error: toastError,
    notice: toastNotice,
  }),
}))
// TaskForm imports PRODUCTION_ROLE_LABELS through @/features/members, whose
// index.ts also pulls in actions.ts (env.client) and queries.ts
// (supabase/server) at module load. Neither is exercised by this component.
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }))
vi.mock("@/lib/env.client", () => ({
  clientEnv: { NEXT_PUBLIC_SITE_URL: "https://pillar.example" },
}))

// jsdom implements neither PointerEvent capture nor scrollIntoView, which
// Radix's Select relies on to open/scroll its portal content.
beforeEach(() => {
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.setPointerCapture ??= () => {}
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
})

// color-contrast can't be computed in jsdom (it is always "incomplete").
async function axeViolations(node: Element) {
  const results = await axe.run(node, {
    rules: { "color-contrast": { enabled: false } },
  })
  return results.violations
}

// taskCreateSchema requires slot member ids to be real UUIDs (member_directory
// ids are), so the fixtures use UUID-shaped ids even though nothing else
// about them is meaningful here.
const MEMBER_1 = "00000000-0000-4000-8000-000000000001"
const MEMBER_2 = "00000000-0000-4000-8000-000000000002"

const OPTIONS: TaskFormOptions = {
  owners: [
    { kind: "section", id: "news", name: "News" },
    { kind: "desk", id: "layout", name: "Layout" },
  ],
  slotMembersByRole: {
    layout_artist: [{ id: MEMBER_1, name: "Staff Layout Artist" }],
    cartoonist: [{ id: MEMBER_2, name: "Head Layout Artist" }],
  },
  allMembers: [
    { id: MEMBER_1, name: "Staff Layout Artist" },
    { id: MEMBER_2, name: "Head Layout Artist" },
  ],
  roleLabels: {
    writer: "Writer",
    layout_artist: "Layout Artist",
    cartoonist: "Cartoonist",
    photojournalist: "Photojournalist",
    broadcast_journalist: "Broadcast Journalist",
    videojournalist: "Videojournalist",
  },
}

function renderForm(options: TaskFormOptions = OPTIONS) {
  return render(<TaskForm options={options} />)
}

async function chooseOption(
  user: ReturnType<typeof userEvent.setup>,
  comboboxName: string | RegExp,
  optionName: string | RegExp
) {
  await user.click(screen.getByRole("combobox", { name: comboboxName }))
  await user.click(await screen.findByRole("option", { name: optionName }))
}

// Fills every required field except the ones the caller overrides, so each
// test only has to describe what it cares about.
async function fillMinimalValidForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Title"), "Lay out the spread")
  await chooseOption(user, "Owner", "News")
  await chooseOption(user, "Role", "Layout Artist")
  await chooseOption(user, "Member", "Staff Layout Artist")
  // userEvent.type() sends keystrokes one at a time, and a datetime-local
  // input rejects an incomplete partial value along the way; set it in one
  // go instead, as a browser's native picker would.
  fireEvent.change(screen.getByLabelText("Due date"), {
    target: { value: "2026-11-01T09:00" },
  })
}

// No slot error shows, inline or on a picker. useFieldArray re-checks the
// slots after an Add slot or Remove in a later effect, so this waits for
// that check to settle before looking.
async function expectNoSlotErrors() {
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
  expect(screen.queryAllByRole("alert")).toEqual([])
  for (const box of screen.getAllByRole("combobox")) {
    expect(box).not.toHaveAttribute("aria-invalid", "true")
  }
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe("TaskForm", () => {
  it("has no axe violations", async () => {
    const { container } = renderForm()
    expect(await axeViolations(container)).toEqual([])
  })

  it("shows no owner error after choosing a desk, from a fresh form or after a section", async () => {
    const user = userEvent.setup()
    renderForm()

    await chooseOption(user, "Owner", "Layout")
    expect(screen.queryByText("Choose one owner")).not.toBeInTheDocument()

    await chooseOption(user, "Owner", "News")
    await chooseOption(user, "Owner", "Layout")
    expect(screen.queryByText("Choose one owner")).not.toBeInTheDocument()
  })

  it("names its slot group Role slots, and draws each slot row as a borderless tan panel", async () => {
    const user = userEvent.setup()
    renderForm()

    expect(screen.getByText("Role slots")).toBeInTheDocument()
    expect(screen.queryByText("Slots")).not.toBeInTheDocument()
    await chooseOption(user, "Role", "Layout Artist")
    const row = screen
      .getByRole("combobox", { name: "Role" })
      .closest("div.bg-muted")
    expect(row).not.toBeNull()
    expect(row!.className).not.toMatch(/\bborder\b/)
  })

  it("clears the owner error a submit left once an owner is chosen", async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(screen.getByRole("button", { name: "Create task" }))
    expect(await screen.findByText("Choose one owner")).toBeInTheDocument()

    await chooseOption(user, "Owner", "Layout")
    await waitFor(() =>
      expect(screen.queryByText("Choose one owner")).not.toBeInTheDocument()
    )
  })

  it("offers exactly the owners it's given, and nothing else (Writers is never among them)", async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(screen.getByRole("combobox", { name: "Owner" }))
    const listbox = await screen.findByRole("listbox")
    const optionNames = within(listbox)
      .getAllByRole("option")
      .map((option) => option.textContent)

    expect(optionNames).toEqual(["News", "Layout"])
    expect(optionNames).not.toContain("Writers")
  })

  it("blocks submit and focuses the due date field when it's empty", async () => {
    const user = userEvent.setup()
    renderForm()

    await user.type(screen.getByLabelText("Title"), "Lay out the spread")
    await chooseOption(user, "Owner", "News")
    await chooseOption(user, "Role", "Layout Artist")
    await chooseOption(user, "Member", "Staff Layout Artist")

    await user.click(screen.getByRole("button", { name: "Create task" }))

    expect(await screen.findByText("Add a due date")).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText("Due date")).toHaveFocus())
    expect(createTaskAction).not.toHaveBeenCalled()
  })

  it("shows an empty Title's error once it is left, before any submit, and clears it as it is typed in", async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(screen.getByLabelText("Title"))
    await user.tab()

    expect(await screen.findByText("Add a title")).toBeInTheDocument()
    expect(screen.getByLabelText("Title")).toHaveAttribute(
      "aria-invalid",
      "true"
    )
    expect(createTaskAction).not.toHaveBeenCalled()

    await user.type(screen.getByLabelText("Title"), "L")
    await waitFor(() =>
      expect(screen.queryByText("Add a title")).not.toBeInTheDocument()
    )
  })

  it("shows no error on a Select opened and closed without a choice", async () => {
    const user = userEvent.setup()
    renderForm()

    for (const name of ["Owner", "Role", "Member"]) {
      await user.click(screen.getByRole("combobox", { name }))
      await screen.findByRole("listbox")
      await user.keyboard("{Escape}")
      await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull())
    }
    await user.tab()
    // Leaving an empty Title runs a validation pass, so the Selects' errors
    // would have shown by the time its own does.
    await user.click(screen.getByLabelText("Title"))
    await user.tab()

    expect(await screen.findByText("Add a title")).toBeInTheDocument()
    expect(screen.getAllByRole("alert")).toHaveLength(1)
    for (const box of screen.getAllByRole("combobox")) {
      expect(box).toHaveAttribute("aria-invalid", "false")
    }
  })

  it("focuses the first error, Title, when an empty form is submitted", async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(screen.getByRole("button", { name: "Create task" }))

    expect(await screen.findByText("Add a title")).toBeInTheDocument()
    expect(screen.getByText("Choose one owner")).toBeInTheDocument()
    expect(screen.getByText("Add a due date")).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveFocus())
    expect(createTaskAction).not.toHaveBeenCalled()
  })

  it("blocks submit with an inline error on a malformed reference link, and focuses it", async () => {
    const user = userEvent.setup()
    renderForm()

    await fillMinimalValidForm(user)
    await user.type(screen.getByLabelText("Reference link 1"), "not-a-url")
    await user.click(screen.getByRole("button", { name: "Create task" }))

    expect(
      await screen.findByText(
        "This doesn't look like a link. Copy the full address from your browser."
      )
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByLabelText("Reference link 1")).toHaveFocus()
    )
    expect(createTaskAction).not.toHaveBeenCalled()
  })

  it("drops empty link rows on save and carries the cleaned links into Copy for Messenger", async () => {
    createTaskAction.mockResolvedValue({ ok: true, data: { id: "task-1" } })
    const user = userEvent.setup()
    renderForm()

    await fillMinimalValidForm(user)
    await user.click(screen.getByRole("button", { name: "Add a link" }))
    await user.click(screen.getByRole("button", { name: "Add a link" }))
    await user.type(screen.getByLabelText("Reference link 1"), "canva.com/x")
    await user.type(screen.getByLabelText("Reference link 3"), "youtu.be/abc")
    await user.click(screen.getByRole("button", { name: "Create task" }))

    await waitFor(() => expect(createTaskAction).toHaveBeenCalledOnce())
    expect(createTaskAction.mock.calls[0][0].referenceUrls).toEqual([
      "https://canva.com/x",
      "https://youtu.be/abc",
    ])
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled())
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal("navigator", { clipboard: { writeText } })
    await toastSuccess.mock.calls[0][1].action.onClick()
    expect(writeText.mock.calls[0][0]).toContain(
      "\n\nReference\n• Canva: https://canva.com/x\n• YouTube: https://youtu.be/abc"
    )
    vi.unstubAllGlobals()
  })

  it("submits the parsed data, toasts Task created, and resets while keeping the owner", async () => {
    createTaskAction.mockResolvedValue({ ok: true, data: { id: "task-1" } })
    const user = userEvent.setup()
    renderForm()

    await fillMinimalValidForm(user)
    await user.click(screen.getByRole("button", { name: "Create task" }))

    await waitFor(() => expect(createTaskAction).toHaveBeenCalledOnce())
    expect(createTaskAction).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Lay out the spread",
        owningSectionId: "news",
        owningDeskId: null,
        dueAt: "2026-11-01T09:00",
        referenceUrls: [],
        description: null,
        slots: [{ role: "layout_artist", memberId: MEMBER_1 }],
      })
    )
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Task created", {
        action: expect.objectContaining({ label: "Copy for Messenger" }),
      })
    )
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal("navigator", { clipboard: { writeText } })
    await toastSuccess.mock.calls[0][1].action.onClick()
    expect(toastSuccess).toHaveBeenCalledWith("Copied — paste it in Messenger.")
    // 09:00 on 2026-11-01 PHT, one Layout Artist slot, the new task's id.
    expect(writeText).toHaveBeenCalledWith(
      "📌 Lay out the spread — Layout Artist: Staff Layout Artist · due Sun, Nov 1, 9:00 AM\nhttps://pillar.example/dashboard/tasks/task-1"
    )
    vi.unstubAllGlobals()

    // Reset: the title is cleared...
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue(""))
    // ...but the owner survives the reset.
    expect(screen.getByRole("combobox", { name: "Owner" })).toHaveTextContent(
      "News"
    )
  })

  it("shows the message in a toast when the action can't reach the clipboard", async () => {
    createTaskAction.mockResolvedValue({ ok: true, data: { id: "task-1" } })
    const user = userEvent.setup()
    renderForm()
    await fillMinimalValidForm(user)
    await user.click(screen.getByRole("button", { name: "Create task" }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled())

    vi.stubGlobal("navigator", {})
    await toastSuccess.mock.calls[0][1].action.onClick()
    vi.unstubAllGlobals()
    expect(toastNotice).toHaveBeenCalledWith(
      "Copy this and paste it in Messenger.",
      expect.objectContaining({
        description: expect.stringContaining("/dashboard/tasks/task-1"),
      })
    )
    expect(toastSuccess).not.toHaveBeenCalledWith(
      "Copied — paste it in Messenger."
    )
  })

  it("toasts the mapped error and doesn't reset when the action fails", async () => {
    createTaskAction.mockResolvedValue({ ok: false, code: "tasks.not_admin" })
    const user = userEvent.setup()
    renderForm()

    await fillMinimalValidForm(user)
    await user.click(screen.getByRole("button", { name: "Create task" }))

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Only the Editorial Board can create tasks."
      )
    )
    expect(screen.getByLabelText("Title")).toHaveValue("Lay out the spread")
  })

  it.each([
    [
      "the action maps an unexpected failure to tasks.create_failed",
      () =>
        createTaskAction.mockResolvedValue({
          ok: false,
          code: "tasks.create_failed",
        }),
    ],
    [
      "the action call itself fails",
      () => createTaskAction.mockRejectedValue(new Error("network error")),
    ],
  ])(
    "toasts Couldn't save — try again. and keeps what was typed when %s",
    async (_, fail) => {
      fail()
      const user = userEvent.setup()
      renderForm()

      await fillMinimalValidForm(user)
      await user.click(screen.getByRole("button", { name: "Create task" }))

      await waitFor(() =>
        expect(toastError).toHaveBeenCalledExactlyOnceWith(
          "Couldn't save — try again."
        )
      )
      expect(toastSuccess).not.toHaveBeenCalled()
      expect(screen.getByLabelText("Title")).toHaveValue("Lay out the spread")
    }
  )

  it("clears the chosen member when the slot's role changes", async () => {
    const user = userEvent.setup()
    renderForm()

    await chooseOption(user, "Role", "Layout Artist")
    await chooseOption(user, "Member", "Staff Layout Artist")
    expect(screen.getByRole("combobox", { name: "Member" })).toHaveTextContent(
      "Staff Layout Artist"
    )

    await chooseOption(user, "Role", "Cartoonist")

    expect(screen.getByRole("combobox", { name: "Member" })).toHaveTextContent(
      "Choose a member"
    )
  })

  it("submits Create task, not Save changes, and calls no edit action", async () => {
    createTaskAction.mockResolvedValue({ ok: true, data: { id: "task-1" } })
    const user = userEvent.setup()
    renderForm()

    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull()
    await fillMinimalValidForm(user)
    await user.click(screen.getByRole("button", { name: "Create task" }))

    await waitFor(() => expect(createTaskAction).toHaveBeenCalledOnce())
    expect(updateTaskAction).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
  })

  it("adds and removes slot rows, keeping at least one", async () => {
    const user = userEvent.setup()
    renderForm()

    expect(screen.getAllByRole("combobox", { name: "Role" })).toHaveLength(1)
    expect(screen.queryByRole("button", { name: /Remove slot/ })).toBeNull()

    await user.click(screen.getByRole("button", { name: "Add slot" }))

    expect(screen.getAllByRole("combobox", { name: "Role" })).toHaveLength(2)
    const removeButtons = screen.getAllByRole("button", { name: /Remove slot/ })
    expect(removeButtons).toHaveLength(2)

    await user.click(removeButtons[0])

    expect(screen.getAllByRole("combobox", { name: "Role" })).toHaveLength(1)
    expect(screen.queryByRole("button", { name: /Remove slot/ })).toBeNull()
  })

  it("shows no slot error for Add slot or Remove before a submit, then shows them once one is made", async () => {
    const user = userEvent.setup()
    renderForm()

    await user.click(screen.getByRole("button", { name: "Add slot" }))
    await expectNoSlotErrors()
    await user.click(screen.getByRole("button", { name: "Add slot" }))
    await expectNoSlotErrors()
    await user.click(screen.getByRole("button", { name: "Remove slot 2" }))
    await expectNoSlotErrors()

    // Two empty Writer slots left: no member on either, which isn't a
    // repeated pair (Story 3.9).
    await user.click(screen.getByRole("button", { name: "Create task" }))

    const slotErrors = await screen.findAllByText("Choose a member", {
      selector: "[data-slot=field-error]",
    })
    expect(slotErrors).toHaveLength(2)
    for (const box of screen.getAllByRole("combobox", { name: "Member" })) {
      expect(box).toHaveAttribute("aria-invalid", "true")
    }
    expect(
      screen.queryByText("The same member already has that role — remove one")
    ).toBeNull()
    expect(screen.queryByText("Invalid UUID")).toBeNull()
    expect(createTaskAction).not.toHaveBeenCalled()
  })

  it("refuses a title Postgres can't store inline, and calls nothing", async () => {
    const user = userEvent.setup()
    renderForm()

    await fillMinimalValidForm(user)
    // One value and an input event, as the staging check sets it.
    fireEvent.input(screen.getByLabelText("Title"), {
      target: { value: "a\u0000b" },
    })
    await user.click(screen.getByRole("button", { name: "Create task" }))

    expect(
      await screen.findByText(
        "This has a character that can't be saved — remove it."
      )
    ).toBeInTheDocument()
    expect(screen.getByLabelText("Title")).toHaveAttribute(
      "aria-invalid",
      "true"
    )
    expect(createTaskAction).not.toHaveBeenCalled()
  })

  it("creates a task whose title holds an emoji", async () => {
    createTaskAction.mockResolvedValue({ ok: true, data: { id: "task-1" } })
    const user = userEvent.setup()
    renderForm()

    await fillMinimalValidForm(user)
    await user.clear(screen.getByLabelText("Title"))
    await user.type(screen.getByLabelText("Title"), "Done 😀")
    await user.click(screen.getByRole("button", { name: "Create task" }))

    await waitFor(() => expect(createTaskAction).toHaveBeenCalledOnce())
    expect(createTaskAction.mock.calls[0]?.[0]).toMatchObject({
      title: "Done 😀",
    })
  })
})

// Edit mode (Story 3.7).

const TASK_ID = "00000000-0000-4000-8000-000000000021"
const SLOT_A = "00000000-0000-4000-8000-000000000031"
const SLOT_B = "00000000-0000-4000-8000-000000000032"
const SLOT_C = "00000000-0000-4000-8000-000000000033"
// Not active any more: in no picker list.
const FORMER = "00000000-0000-4000-8000-000000000009"
const STALE =
  "Something changed since you opened this. Review the latest and try again."

// SLOT_A's member is on the Layout Artist desk list; SLOT_B's isn't on the
// Cartoonist one; SLOT_C's member left (the read names them "Former member").
const TASK: TaskEdit = {
  id: TASK_ID,
  title: "Lay out the spread",
  description: "Two pages.",
  ownerName: "Layout",
  dueAtInput: "2026-10-31T23:30",
  referenceUrls: ["https://example.com/brief"],
  deliverables: [],
  slots: [
    {
      id: SLOT_A,
      role: "layout_artist",
      memberId: MEMBER_1,
      memberName: "Staff Layout Artist",
      state: "awaiting_response",
      linkCount: 0,
    },
    {
      id: SLOT_B,
      role: "cartoonist",
      memberId: MEMBER_1,
      memberName: "Staff Layout Artist",
      state: "awaiting_response",
      linkCount: 0,
    },
    {
      id: SLOT_C,
      role: "photojournalist",
      memberId: FORMER,
      memberName: "Former member",
      state: "needs_reassignment",
      linkCount: 0,
    },
  ],
  done: false,
  canManage: true,
  updatedAt: "2026-10-30T02:15:42.123456+00:00",
}

// Each existing slot carries the member it loaded with (Story 3.3), so a
// save over a reassignment made since is refused as stale.
const LOADED_SLOTS = [
  {
    id: SLOT_A,
    loadedMemberId: MEMBER_1,
    role: "layout_artist",
    memberId: MEMBER_1,
  },
  {
    id: SLOT_B,
    loadedMemberId: MEMBER_1,
    role: "cartoonist",
    memberId: MEMBER_1,
  },
  {
    id: SLOT_C,
    loadedMemberId: FORMER,
    role: "photojournalist",
    memberId: FORMER,
  },
]

// As the edit page renders it: keyed with taskEditKey, so a re-read that
// brings a newer task remounts the form.
function EditPage({
  task = TASK,
  onCopied,
}: {
  task?: TaskEdit
  onCopied?: () => void
}) {
  return (
    <TaskForm
      key={taskEditKey(task)}
      options={OPTIONS}
      task={task}
      onCopied={onCopied}
    />
  )
}

const memberBoxes = () => screen.getAllByRole("combobox", { name: "Member" })
const save = () => screen.getByRole("button", { name: "Save changes" })

async function choose(
  user: ReturnType<typeof userEvent.setup>,
  combobox: HTMLElement,
  optionName: string
) {
  await user.click(combobox)
  await user.click(await screen.findByRole("option", { name: optionName }))
}

describe("TaskForm in edit mode", () => {
  it("opens prefilled, with the due date as PHT and Save changes instead of Create task", () => {
    render(<EditPage />)

    expect(screen.getByLabelText("Title")).toHaveValue("Lay out the spread")
    expect(screen.getByLabelText("Description")).toHaveValue("Two pages.")
    expect(screen.getByLabelText("Due date")).toHaveValue("2026-10-31T23:30")
    expect(screen.getByLabelText("Reference link 1")).toHaveValue(
      "https://example.com/brief"
    )
    expect(memberBoxes().map((box) => box.textContent)).toEqual([
      "Staff Layout Artist",
      "Staff Layout Artist",
      "Former member",
    ])
    expect(save()).toBeEnabled()
    expect(screen.queryByRole("button", { name: "Create task" })).toBeNull()
  })

  it("shows the owner as read-only text, with no owner picker", () => {
    render(<EditPage />)

    expect(screen.queryByRole("combobox", { name: "Owner" })).toBeNull()
    expect(screen.getByRole("group", { name: "Owner" })).toHaveTextContent(
      "Layout"
    )
  })

  it("shows each existing slot's role read-only, and offers a role picker only on a new slot", async () => {
    const user = userEvent.setup()
    render(<EditPage />)

    expect(screen.queryByRole("combobox", { name: "Role" })).toBeNull()
    expect(
      screen
        .getAllByRole("group", { name: "Role" })
        .map((group) => group.textContent)
    ).toEqual(["RoleLayout Artist", "RoleCartoonist", "RolePhotojournalist"])

    await user.click(screen.getByRole("button", { name: "Add slot" }))

    expect(screen.getAllByRole("combobox", { name: "Role" })).toHaveLength(1)
  })

  it("starts Show everyone on only for a slot whose member isn't on the role's desk list", () => {
    render(<EditPage />)

    // SLOT_C's role has no desk list, so it has no Show everyone at all.
    const toggles = screen.getAllByRole("checkbox", { name: "Show everyone" })
    expect(toggles).toHaveLength(2)
    expect(toggles[0]).not.toBeChecked()
    expect(toggles[1]).toBeChecked()
  })

  it('keeps a member the pickers no longer offer as "Former member"', async () => {
    const user = userEvent.setup()
    render(<EditPage />)

    await user.click(memberBoxes()[2])
    const names = within(await screen.findByRole("listbox"))
      .getAllByRole("option")
      .map((option) => option.textContent)

    expect(names).toEqual([
      "Staff Layout Artist",
      "Head Layout Artist",
      "Former member",
    ])
  })

  it("saves the task id, the fields and every slot (ids on the existing ones only, no owner), toasts Task saved. with no action, and goes to Task detail", async () => {
    updateTaskAction.mockResolvedValue({
      ok: true,
      data: { taskId: TASK_ID, newAssignee: false },
    })
    const user = userEvent.setup()
    render(<EditPage />)

    await user.clear(screen.getByLabelText("Title"))
    await user.type(screen.getByLabelText("Title"), "Lay out the spread, v2")
    fireEvent.change(screen.getByLabelText("Due date"), {
      target: { value: "2026-11-05T17:00" },
    })
    await user.click(save())

    await waitFor(() =>
      expect(push).toHaveBeenCalledExactlyOnceWith(
        `/dashboard/tasks/${TASK_ID}`
      )
    )
    expect(updateTaskAction).toHaveBeenCalledExactlyOnceWith({
      taskId: TASK_ID,
      title: "Lay out the spread, v2",
      description: "Two pages.",
      dueAt: "2026-11-05T17:00",
      referenceUrls: ["https://example.com/brief"],
      loadedReferenceUrls: ["https://example.com/brief"],
      slots: LOADED_SLOTS,
    })
    expect(toastSuccess).toHaveBeenCalledExactlyOnceWith(
      "Task saved.",
      undefined
    )
    expect(createTaskAction).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
    // Nothing resends the save while the page leaves.
    expect(save()).toBeDisabled()
  })

  it("goes straight to Task detail from Cancel when nothing changed", async () => {
    const user = userEvent.setup()
    render(<EditPage />)

    await user.click(screen.getByRole("button", { name: "Cancel" }))

    expect(push).toHaveBeenCalledExactlyOnceWith(`/dashboard/tasks/${TASK_ID}`)
    expect(screen.queryByRole("alertdialog")).toBeNull()
  })

  it("asks before Cancel throws changes away: Keep editing stays, Discard changes leaves", async () => {
    const user = userEvent.setup()
    render(<EditPage />)
    await user.type(screen.getByLabelText("Title"), " v2")

    await user.click(screen.getByRole("button", { name: "Cancel" }))

    const dialog = await screen.findByRole("alertdialog", {
      name: "Discard your changes?",
    })
    expect(push).not.toHaveBeenCalled()
    const keep = within(dialog).getByRole("button", { name: "Keep editing" })
    expect(keep).toHaveFocus()
    expect(keep).toHaveAttribute("data-variant", "default")

    await user.click(keep)
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    expect(push).not.toHaveBeenCalled()
    expect(screen.getByLabelText("Title")).toHaveValue("Lay out the spread v2")

    await user.click(screen.getByRole("button", { name: "Cancel" }))
    await user.click(
      await screen.findByRole("button", { name: "Discard changes" })
    )
    expect(push).toHaveBeenCalledExactlyOnceWith(`/dashboard/tasks/${TASK_ID}`)
  })

  it("guards a reload with beforeunload only while the edit form is dirty", async () => {
    const user = userEvent.setup()
    render(<EditPage />)
    const fire = () => {
      const event = new Event("beforeunload", { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }

    expect(fire()).toBe(false)
    await user.type(screen.getByLabelText("Title"), " v2")
    expect(fire()).toBe(true)
    await user.clear(screen.getByLabelText("Title"))
    await user.type(screen.getByLabelText("Title"), "Lay out the spread")
    expect(fire()).toBe(false)
  })

  it("offers no Cancel when creating", () => {
    renderForm()

    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull()
  })

  it("calls onCopied when the saved toast's Copy for Messenger worked", async () => {
    updateTaskAction.mockResolvedValue({
      ok: true,
      data: { taskId: TASK_ID, newAssignee: true },
    })
    const onCopied = vi.fn()
    const user = userEvent.setup()
    render(<EditPage onCopied={onCopied} />)

    await choose(user, memberBoxes()[1], "Head Layout Artist")
    await user.click(save())
    await waitFor(() => expect(push).toHaveBeenCalledOnce())

    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    })
    await toastSuccess.mock.calls[0][1].action.onClick()

    expect(onCopied).toHaveBeenCalledOnce()
  })

  it("sends a reassigned slot with its id and the member it loaded, a new one with neither, and offers Copy for Messenger when a slot got a new member", async () => {
    updateTaskAction.mockResolvedValue({
      ok: true,
      data: { taskId: TASK_ID, newAssignee: true },
    })
    const user = userEvent.setup()
    render(<EditPage />)

    await choose(user, memberBoxes()[1], "Head Layout Artist")
    await user.click(screen.getByRole("button", { name: "Add slot" }))
    await choose(user, memberBoxes()[3], "Head Layout Artist")
    await user.click(save())

    await waitFor(() => expect(push).toHaveBeenCalledOnce())
    expect(updateTaskAction.mock.calls[0][0].slots).toEqual([
      LOADED_SLOTS[0],
      {
        id: SLOT_B,
        loadedMemberId: MEMBER_1,
        role: "cartoonist",
        memberId: MEMBER_2,
      },
      LOADED_SLOTS[2],
      { role: "writer", memberId: MEMBER_2 },
    ])
    expect(updateTaskAction.mock.calls[0][0].slots[3]).not.toHaveProperty(
      "loadedMemberId"
    )
    expect(toastSuccess).toHaveBeenCalledWith("Task saved.", {
      action: expect.objectContaining({ label: "Copy for Messenger" }),
    })

    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal("navigator", { clipboard: { writeText } })
    await toastSuccess.mock.calls[0][1].action.onClick()
    expect(toastSuccess).toHaveBeenCalledWith("Copied — paste it in Messenger.")
    // 23:30 on 2026-10-31 PHT, every slot as it stands (the unchanged Photojournalist slot stays handed back), the task's own link.
    expect(writeText).toHaveBeenCalledWith(
      `📌 Lay out the spread — Layout Artist: Staff Layout Artist / Cartoonist: Head Layout Artist / Photojournalist: needs someone / Writer: Head Layout Artist · due Sat, Oct 31, 11:30 PM\nhttps://pillar.example/dashboard/tasks/${TASK_ID}\n\nReference\n• example.com: https://example.com/brief`
    )
  })

  it("names the new member for a changed handed-back slot, and keeps the unchanged slots' names and states", async () => {
    updateTaskAction.mockResolvedValue({
      ok: true,
      data: { taskId: TASK_ID, newAssignee: true },
    })
    const user = userEvent.setup()
    render(<EditPage />)

    // The Photojournalist slot (FORMER, needs_reassignment) gets a new member.
    await choose(user, memberBoxes()[2], "Head Layout Artist")
    await user.click(save())
    await waitFor(() => expect(push).toHaveBeenCalledOnce())

    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal("navigator", { clipboard: { writeText } })
    await toastSuccess.mock.calls[0][1].action.onClick()
    const head = writeText.mock.calls[0][0].split("\n")[0]
    expect(head).toContain("Photojournalist: Head Layout Artist")
    expect(head).not.toContain("needs someone")
    expect(head).toContain(
      "Layout Artist: Staff Layout Artist / Cartoonist: Staff Layout Artist"
    )
  })

  it.each([
    ["tasks.stale", STALE],
    ["tasks.not_found", "This task was deleted or the link is wrong."],
    ["tasks.not_approver", "Only the task's head or a top editor can do that."],
    ["auth.not_active", "Sign in to do that."],
    // A member the form offered left while it was open.
    ["tasks.invalid_slot_member", STALE],
    // The task was marked Done while the form was open.
    ["tasks.not_allowed", "Couldn't save — try again."],
  ])("toasts %s's copy and re-reads the page", async (code, copy) => {
    updateTaskAction.mockResolvedValue({ ok: false, code })
    const user = userEvent.setup()
    render(<EditPage />)

    await user.click(save())

    await waitFor(() => expect(toastError).toHaveBeenCalledWith(copy))
    expect(refresh).toHaveBeenCalledOnce()
    expect(push).not.toHaveBeenCalled()
    expect(toastSuccess).not.toHaveBeenCalled()
  })

  it("remounts on the latest task once the re-read after a stale save brings it, dropping what was typed", async () => {
    updateTaskAction.mockResolvedValue({ ok: false, code: "tasks.stale" })
    const user = userEvent.setup()
    const { rerender } = render(<EditPage />)

    await user.clear(screen.getByLabelText("Title"))
    await user.type(screen.getByLabelText("Title"), "My title")
    await user.click(save())
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(screen.getByLabelText("Title")).toHaveValue("My title")

    // Another approver saved first: a new title, and SLOT_B removed.
    rerender(
      <EditPage
        task={{
          ...TASK,
          title: "Their title",
          slots: [TASK.slots[0], TASK.slots[2]],
          updatedAt: "2026-10-30T03:00:00.000001+00:00",
        }}
      />
    )

    expect(screen.getByLabelText("Title")).toHaveValue("Their title")
    expect(memberBoxes()).toHaveLength(2)
    expect(save()).toBeEnabled()
  })

  it.each([
    [
      "tasks.duplicate_slot",
      "The same member already has that role — remove one.",
    ],
    ["tasks.save_failed", "Couldn't save — try again."],
  ])(
    "toasts %s's copy and keeps what was typed, without re-reading",
    async (code, copy) => {
      updateTaskAction.mockResolvedValue({ ok: false, code })
      const user = userEvent.setup()
      render(<EditPage />)

      await user.clear(screen.getByLabelText("Title"))
      await user.type(screen.getByLabelText("Title"), "My title")
      await user.click(save())

      await waitFor(() => expect(toastError).toHaveBeenCalledWith(copy))
      expect(refresh).not.toHaveBeenCalled()
      expect(push).not.toHaveBeenCalled()
      expect(screen.getByLabelText("Title")).toHaveValue("My title")
      expect(save()).toBeEnabled()
    }
  )

  it("toasts the generic copy and keeps what was typed when the call itself fails", async () => {
    updateTaskAction.mockRejectedValue(new Error("network"))
    const user = userEvent.setup()
    render(<EditPage />)

    await user.clear(screen.getByLabelText("Title"))
    await user.type(screen.getByLabelText("Title"), "My title")
    await user.click(save())

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Couldn't save — try again.")
    )
    expect(refresh).not.toHaveBeenCalled()
    expect(screen.getByLabelText("Title")).toHaveValue("My title")
  })

  it("shows no slot error for two added slots before a save", async () => {
    const user = userEvent.setup()
    render(<EditPage />)

    await user.click(screen.getByRole("button", { name: "Add slot" }))
    await expectNoSlotErrors()
    await user.click(screen.getByRole("button", { name: "Add slot" }))
    await expectNoSlotErrors()
    expect(memberBoxes()).toHaveLength(5)
  })

  it("refuses a repeated role and member inline, as create does, keeping the values", async () => {
    const user = userEvent.setup()
    render(<EditPage />)

    await user.click(screen.getByRole("button", { name: "Add slot" }))
    await choose(
      user,
      screen.getByRole("combobox", { name: "Role" }),
      "Layout Artist"
    )
    await choose(user, memberBoxes()[3], "Staff Layout Artist")
    await user.click(save())

    expect(
      await screen.findByText(
        "The same member already has that role — remove one"
      )
    ).toBeInTheDocument()
    expect(updateTaskAction).not.toHaveBeenCalled()
    expect(memberBoxes()).toHaveLength(4)
    expect(memberBoxes()[3]).toHaveTextContent("Staff Layout Artist")
  })

  it("saves a loaded link left unchanged, even one a new link would be refused for, and never cleans it", async () => {
    updateTaskAction.mockResolvedValue({
      ok: true,
      data: { taskId: TASK_ID, newAssignee: false },
    })
    const odd = "https://example.com/has a space"
    const user = userEvent.setup()
    render(<EditPage task={{ ...TASK, referenceUrls: [odd] }} />)

    const row = screen.getByLabelText("Reference link 1")
    await user.click(row)
    await user.tab()
    expect(row).toHaveValue(odd)
    expect(row).not.toHaveAttribute("aria-invalid", "true")
    await user.click(save())

    await waitFor(() => expect(updateTaskAction).toHaveBeenCalledOnce())
    expect(updateTaskAction.mock.calls[0][0]).toMatchObject({
      referenceUrls: [odd],
      loadedReferenceUrls: [odd],
    })
  })

  it("shows the server's refusal of the list under the field, not as a toast, and clears it on the next save", async () => {
    updateTaskAction.mockResolvedValueOnce({
      ok: false,
      code: "tasks.invalid_links",
    })
    const user = userEvent.setup()
    render(<EditPage />)

    await user.click(save())

    const message = await screen.findByText(
      "A link didn't save. Check the links and try again."
    )
    expect(toastError).not.toHaveBeenCalled()
    expect(
      screen.getByLabelText("Reference link 1").getAttribute("aria-describedby")
    ).toContain(message.id)

    updateTaskAction.mockResolvedValueOnce({
      ok: true,
      data: { taskId: TASK_ID, newAssignee: false },
    })
    await user.click(save())
    await waitFor(() => expect(push).toHaveBeenCalled())
    expect(
      screen.queryByText("A link didn't save. Check the links and try again.")
    ).toBeNull()
  })

  it("validates the fields as create does", async () => {
    const user = userEvent.setup()
    render(<EditPage />)

    await user.clear(screen.getByLabelText("Title"))
    await user.clear(screen.getByLabelText("Reference link 1"))
    await user.type(screen.getByLabelText("Reference link 1"), "not-a-url")
    await user.click(save())

    expect(await screen.findByText("Add a title")).toBeInTheDocument()
    expect(
      screen.getByText(
        "This doesn't look like a link. Copy the full address from your browser."
      )
    ).toBeInTheDocument()
    expect(updateTaskAction).not.toHaveBeenCalled()
  })

  it("shows a cleared Title's error once it is left, before any save", async () => {
    const user = userEvent.setup()
    render(<EditPage />)

    await user.clear(screen.getByLabelText("Title"))
    await user.tab()

    expect(await screen.findByText("Add a title")).toBeInTheDocument()
    expect(screen.getByLabelText("Title")).toHaveAttribute(
      "aria-invalid",
      "true"
    )
    expect(updateTaskAction).not.toHaveBeenCalled()
  })

  it("removes an existing slot, keeping at least one", async () => {
    updateTaskAction.mockResolvedValue({
      ok: true,
      data: { taskId: TASK_ID, newAssignee: false },
    })
    const user = userEvent.setup()
    render(<EditPage />)

    await user.click(screen.getByRole("button", { name: "Remove slot 2" }))
    await user.click(save())

    await waitFor(() => expect(updateTaskAction).toHaveBeenCalledOnce())
    expect(updateTaskAction.mock.calls[0][0].slots).toEqual([
      LOADED_SLOTS[0],
      LOADED_SLOTS[2],
    ])
  })

  describe("deliverable links", () => {
    const WITH_LINKS: TaskEdit = {
      ...TASK,
      slots: TASK.slots.map((slot) =>
        slot.id === SLOT_B
          ? { ...slot, linkCount: 2 }
          : slot.id === SLOT_A
            ? { ...slot, linkCount: 1 }
            : slot
      ),
      deliverables: [
        {
          role: "layout_artist",
          urls: ["https://www.canva.com/design/DAF1/edit"],
        },
        {
          role: "cartoonist",
          urls: ["https://example.org/1", "https://example.org/2"],
        },
      ],
    }

    it("shows a muted count under a slot's role only when it has links", () => {
      render(<EditPage task={WITH_LINKS} />)

      const roles = screen.getAllByRole("group", { name: "Role" })
      expect(roles[0]).toHaveTextContent("1 deliverable link")
      expect(roles[0]).not.toHaveTextContent("1 deliverable links")
      expect(roles[1]).toHaveTextContent("2 deliverable links")
      expect(roles[2]).not.toHaveTextContent("deliverable")
    })

    it("still offers Remove on a slot with links: the database refuses the save", () => {
      render(<EditPage task={WITH_LINKS} />)

      expect(
        screen.getAllByRole("button", { name: /Remove slot/ })
      ).toHaveLength(3)
    })

    it("puts the refused slot back where it was, with the message under it and focus on its member picker, keeping every other edit", async () => {
      updateTaskAction.mockResolvedValue({
        ok: false,
        code: "tasks.slot_has_links",
        params: { role: "cartoonist" },
      })
      const user = userEvent.setup()
      render(<EditPage task={WITH_LINKS} />)

      await user.clear(screen.getByLabelText("Title"))
      await user.type(screen.getByLabelText("Title"), "Edited title")
      await user.click(screen.getByRole("button", { name: "Remove slot 2" }))
      expect(memberBoxes()).toHaveLength(2)
      await user.click(save())

      await waitFor(() => expect(memberBoxes()).toHaveLength(3))
      const message =
        "Cartoonist has deliverable links. Remove them on the task first, or reassign the slot."
      expect(screen.getByText(message)).toBeInTheDocument()
      expect(memberBoxes()[1]).toHaveFocus()
      expect(memberBoxes()[1]).toHaveAccessibleDescription(message)
      expect(
        screen
          .getAllByRole("group", { name: "Role" })
          .map((group) => group.textContent)
      ).toEqual([
        "RoleLayout Artist1 deliverable link",
        "RoleCartoonist2 deliverable links",
        "RolePhotojournalist",
      ])
      expect(screen.getByLabelText("Title")).toHaveValue("Edited title")
      // No toast, no reload: what was typed stays.
      expect(toastError).not.toHaveBeenCalled()
      expect(refresh).not.toHaveBeenCalled()
      expect(push).not.toHaveBeenCalled()

      // The next save sends the slot again, as loaded, and clears the message.
      updateTaskAction.mockResolvedValue({
        ok: true,
        data: { taskId: TASK_ID, newAssignee: false },
      })
      await user.click(save())
      await waitFor(() => expect(push).toHaveBeenCalledOnce())
      expect(updateTaskAction.mock.calls[1][0].slots).toEqual(LOADED_SLOTS)
    })

    it("carries every deliverable link, loaded with the task, into the saved toast's Copy for Messenger", async () => {
      updateTaskAction.mockResolvedValue({
        ok: true,
        data: { taskId: TASK_ID, newAssignee: true },
      })
      const user = userEvent.setup()
      render(<EditPage task={WITH_LINKS} />)

      await choose(user, memberBoxes()[1], "Head Layout Artist")
      await user.click(save())
      await waitFor(() => expect(push).toHaveBeenCalledOnce())

      const writeText = vi.fn().mockResolvedValue(undefined)
      vi.stubGlobal("navigator", { clipboard: { writeText } })
      await toastSuccess.mock.calls[0][1].action.onClick()
      expect(writeText.mock.calls[0][0]).toContain(
        "\n\nReference\n• example.com: https://example.com/brief\n\nLayout Artist\n• Canva: https://www.canva.com/design/DAF1/edit\n\nCartoonist\n• example.org: https://example.org/1\n• example.org: https://example.org/2"
      )
      vi.unstubAllGlobals()
    })

    it("has no axe violations with link counts and the refusal showing", async () => {
      updateTaskAction.mockResolvedValue({
        ok: false,
        code: "tasks.slot_has_links",
        params: { role: "cartoonist" },
      })
      const user = userEvent.setup()
      const { container } = render(<EditPage task={WITH_LINKS} />)
      await user.click(screen.getByRole("button", { name: "Remove slot 2" }))
      await user.click(save())
      await screen.findByText(/has deliverable links/)

      expect(await axeViolations(container)).toEqual([])
    })
  })

  it("keeps a slot's current member in its list after Show everyone is unchecked", async () => {
    updateTaskAction.mockResolvedValue({
      ok: true,
      data: { taskId: TASK_ID, newAssignee: false },
    })
    const user = userEvent.setup()
    render(<EditPage />)

    // SLOT_B's member isn't on the Cartoonist desk list, so it opened on
    // everyone.
    const toggle = screen.getAllByRole("checkbox", { name: "Show everyone" })[1]
    await user.click(toggle)
    expect(toggle).not.toBeChecked()

    expect(memberBoxes()[1]).toHaveTextContent("Staff Layout Artist")
    await user.click(memberBoxes()[1])
    const names = within(await screen.findByRole("listbox"))
      .getAllByRole("option")
      .map((option) => option.textContent)
    expect(names).toEqual(["Head Layout Artist", "Staff Layout Artist"])
    await user.keyboard("{Escape}")

    await user.click(save())
    await waitFor(() => expect(updateTaskAction).toHaveBeenCalledOnce())
    expect(updateTaskAction.mock.calls[0][0].slots[1]).toEqual(LOADED_SLOTS[1])
  })

  it("keeps a member picked from everyone in the list after Show everyone is unchecked", async () => {
    const user = userEvent.setup()
    render(<EditPage />)

    // SLOT_A opened on its desk list; pick someone from everyone, then
    // narrow the list again.
    const toggle = screen.getAllByRole("checkbox", { name: "Show everyone" })[0]
    await user.click(toggle)
    await choose(user, memberBoxes()[0], "Head Layout Artist")
    await user.click(toggle)

    expect(memberBoxes()[0]).toHaveTextContent("Head Layout Artist")
  })

  describe("on a Done task", () => {
    const DONE: TaskEdit = { ...TASK, done: true }

    it("shows every slot's role and member as read-only text, with no Add slot, Remove or Show everyone", () => {
      render(<EditPage task={DONE} />)

      expect(screen.queryAllByRole("combobox", { name: "Member" })).toEqual([])
      expect(screen.queryAllByRole("combobox", { name: "Role" })).toEqual([])
      expect(
        screen
          .getAllByRole("group", { name: "Member" })
          .map((group) => group.textContent)
      ).toEqual([
        "MemberStaff Layout Artist",
        "MemberStaff Layout Artist",
        "MemberFormer member",
      ])
      expect(screen.getAllByRole("group", { name: "Role" })).toHaveLength(3)
      expect(screen.queryByRole("button", { name: "Add slot" })).toBeNull()
      expect(screen.queryByRole("button", { name: /Remove slot/ })).toBeNull()
      expect(screen.queryByRole("checkbox")).toBeNull()
    })

    it("still edits the fields, and sends the slots as stored", async () => {
      updateTaskAction.mockResolvedValue({
        ok: true,
        data: { taskId: TASK_ID, newAssignee: false },
      })
      const user = userEvent.setup()
      render(<EditPage task={DONE} />)

      await user.clear(screen.getByLabelText("Title"))
      await user.type(screen.getByLabelText("Title"), "Done, renamed")
      await user.click(save())

      await waitFor(() => expect(updateTaskAction).toHaveBeenCalledOnce())
      expect(updateTaskAction.mock.calls[0][0]).toEqual({
        taskId: TASK_ID,
        title: "Done, renamed",
        description: "Two pages.",
        dueAt: "2026-10-31T23:30",
        referenceUrls: ["https://example.com/brief"],
        loadedReferenceUrls: ["https://example.com/brief"],
        slots: LOADED_SLOTS,
      })
    })

    it("has no axe violations", async () => {
      const { container } = render(<EditPage task={DONE} />)
      expect(await axeViolations(container)).toEqual([])
    })
  })

  it("has no axe violations", async () => {
    const { container } = render(<EditPage />)
    expect(await axeViolations(container)).toEqual([])
  })

  describe("New task sheet support", () => {
    it("opens on the prefilled owner and due date", () => {
      render(
        <TaskForm
          options={OPTIONS}
          defaultValues={{ owner: "desk:layout", dueAt: "2026-11-20T17:00" }}
        />
      )

      expect(screen.getByRole("combobox", { name: "Owner" })).toHaveTextContent(
        "Layout"
      )
      expect(screen.getByLabelText("Due date")).toHaveValue("2026-11-20T17:00")
    })

    it("offers three due presets that set the field and clear its error", async () => {
      vi.useFakeTimers({ toFake: ["Date"] })
      // Fri Nov 20 2026, 9:00 AM in Manila.
      vi.setSystemTime(new Date("2026-11-20T01:00:00Z"))
      const user = userEvent.setup()
      renderForm()

      expect(
        screen
          .getAllByRole("button", { name: /5 PM$/ })
          .map((b) => b.textContent)
      ).toEqual(["Today 5 PM", "Tomorrow 5 PM", "Next Friday 5 PM"])

      await user.click(screen.getByRole("button", { name: "Create task" }))
      expect(await screen.findByText("Add a due date")).toBeInTheDocument()

      await user.click(screen.getByRole("button", { name: "Next Friday 5 PM" }))

      expect(screen.getByLabelText("Due date")).toHaveValue("2026-11-27T17:00")
      await waitFor(() =>
        expect(screen.queryByText("Add a due date")).not.toBeInTheDocument()
      )
      vi.useRealTimers()
    })

    it("hands the new id and Messenger text to onCreated instead of toasting and resetting", async () => {
      createTaskAction.mockResolvedValue({ ok: true, data: { id: "task-1" } })
      const onCreated = vi.fn()
      const user = userEvent.setup()
      render(<TaskForm options={OPTIONS} onCreated={onCreated} />)
      await fillMinimalValidForm(user)

      await user.click(screen.getByRole("button", { name: "Create task" }))

      await waitFor(() => expect(onCreated).toHaveBeenCalledOnce())
      expect(onCreated).toHaveBeenCalledWith(
        "task-1",
        expect.stringContaining("Lay out the spread")
      )
      expect(toastSuccess).not.toHaveBeenCalled()
      expect(screen.getByLabelText("Title")).toHaveValue("Lay out the spread")
    })

    it("reports whether it differs from its prefills", async () => {
      const onDirtyChange = vi.fn()
      const user = userEvent.setup()
      render(
        <TaskForm
          options={OPTIONS}
          defaultValues={{ owner: "desk:layout" }}
          onDirtyChange={onDirtyChange}
        />
      )
      expect(onDirtyChange).toHaveBeenLastCalledWith(false)

      await user.type(screen.getByLabelText("Title"), "x")
      expect(onDirtyChange).toHaveBeenLastCalledWith(true)
    })

    it("leaves the submit button to the one outside, which submits it by form id", async () => {
      createTaskAction.mockResolvedValue({ ok: true, data: { id: "task-1" } })
      const user = userEvent.setup()
      render(
        <>
          <TaskForm options={OPTIONS} formId="f" hideSubmit />
          <button type="submit" form="f">
            Outside
          </button>
        </>
      )
      expect(
        screen.queryByRole("button", { name: "Create task" })
      ).not.toBeInTheDocument()
      await fillMinimalValidForm(user)

      await user.click(screen.getByRole("button", { name: "Outside" }))

      await waitFor(() => expect(createTaskAction).toHaveBeenCalledOnce())
    })

    it("labels members with their open slots when the options carry them", async () => {
      const user = userEvent.setup()
      renderForm({
        ...OPTIONS,
        slotMembersByRole: {
          layout_artist: [
            { id: MEMBER_1, name: "Staff Layout Artist", openSlots: 0 },
          ],
        },
      })
      await chooseOption(user, "Role", "Layout Artist")

      await user.click(screen.getByRole("combobox", { name: "Member" }))

      expect(
        await screen.findByRole("option", {
          name: "Staff Layout Artist · 0 active",
        })
      ).toBeInTheDocument()
    })
  })
})
