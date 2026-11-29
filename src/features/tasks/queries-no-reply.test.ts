import { afterEach, describe, expect, it, vi } from "vitest"

const { createClient, getCurrentMember } = vi.hoisted(() => ({
  createClient: vi.fn(),
  getCurrentMember: vi.fn(),
}))

vi.mock("@/lib/supabase/server", () => ({ createClient }))
vi.mock("@/features/members/queries", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getCurrentMember,
}))
vi.mock("@/lib/env.client", () => ({
  clientEnv: { NEXT_PUBLIC_SITE_URL: "https://pillar.example" },
}))
vi.mock("@/features/members/actions", () => ({}))

import { getNoReplyForViewer } from "./queries/no-reply"

afterEach(() => {
  vi.clearAllMocks()
})

type Call = { method: string; args: unknown[] }

const T1 = "00000000-0000-4000-8000-0000000000b1"
const T2 = "00000000-0000-4000-8000-0000000000b2"
const T3 = "00000000-0000-4000-8000-0000000000b3"
const S1 = "00000000-0000-4000-8000-0000000000c1"
const S2 = "00000000-0000-4000-8000-0000000000c2"
const S3 = "00000000-0000-4000-8000-0000000000c3"
const S4 = "00000000-0000-4000-8000-0000000000c4"
const LAYOUT = "00000000-0000-4000-8000-0000000000a1"
const WRITER = "00000000-0000-4000-8000-0000000000a2"
const GONE = "00000000-0000-4000-8000-0000000000a3"

// Waiting since, oldest first: V1 < V2 < V3.
const V1 = "2026-11-01T02:15:42.123456+00:00"
const V2 = "2026-11-02T03:15:42.654321+00:00"
const V3 = "2026-11-03T04:15:42.000001+00:00"

// As the database returns them, soonest id first: T1 (Layout) has S2 (newer)
// and S1 (older, member gone); T2 (News) has S3; T3 (another desk) has S4.
const TASKS = [
  {
    id: T1,
    title: "Lay out the spread",
    due_at: "2099-01-01T00:00:00+00:00",
    reference_urls: ["https://example.com/ref"],
    task_assignments: [
      { id: S2, role: "layout_artist", member_id: LAYOUT, updated_at: V2 },
      { id: S1, role: "cartoonist", member_id: GONE, updated_at: V1 },
    ],
  },
  {
    id: T2,
    title: "Write the story",
    due_at: "2099-01-02T00:00:00+00:00",
    reference_urls: [],
    task_assignments: [
      { id: S3, role: "writer", member_id: WRITER, updated_at: V3 },
    ],
  },
  {
    id: T3,
    title: "Another desk's",
    due_at: "2099-01-03T00:00:00+00:00",
    reference_urls: [],
    task_assignments: [
      { id: S4, role: "writer", member_id: WRITER, updated_at: V1 },
    ],
  },
]

const capabilities = (taskId: string, canManage: boolean) => ({
  task_id: taskId,
  allowed_moves: [],
  respondable_slot_ids: [],
  hand_back_slot_ids: [],
  can_review: false,
  can_reopen: false,
  can_manage: canManage,
  can_reassign: false,
})

type Fixture = {
  capabilities?: unknown
  tasksError?: unknown
  capabilitiesError?: unknown
  directoryError?: unknown
}

function mockRead(fixture: Fixture = {}) {
  const taskCalls: Call[] = []
  const rpc = vi.fn(async () => ({
    data: fixture.capabilities ?? [
      capabilities(T1, true),
      capabilities(T2, true),
      capabilities(T3, false),
    ],
    error: fixture.capabilitiesError ?? null,
  }))
  const recorder = (calls: Call[], result: () => unknown) => {
    const builder: Record<string, unknown> = {}
    for (const method of ["select", "order", "eq", "neq", "in"]) {
      builder[method] = (...args: unknown[]) => {
        calls.push({ method, args })
        return builder
      }
    }
    builder.then = (resolve: (value: unknown) => void) => resolve(result())
    return builder
  }
  const from = vi.fn((table: string) => {
    if (table === "tasks") {
      return recorder(taskCalls, () => ({
        data: TASKS,
        error: fixture.tasksError ?? null,
      }))
    }
    if (table === "member_directory") {
      return recorder([], () => ({
        data: [
          { id: LAYOUT, name: "Sam Layout" },
          { id: WRITER, name: "Olive Writer" },
        ],
        error: fixture.directoryError ?? null,
      }))
    }
    if (table === "task_deliverable_links") {
      return recorder([], () => ({ data: [], error: null }))
    }
    if (table === "task_assignments") {
      return recorder([], () => ({
        data: [
          {
            id: S1,
            task_id: T1,
            role: "cartoonist",
            member_id: GONE,
            state: "awaiting_response",
          },
          {
            id: S2,
            task_id: T1,
            role: "layout_artist",
            member_id: LAYOUT,
            state: "awaiting_response",
          },
          {
            id: S3,
            task_id: T2,
            role: "writer",
            member_id: WRITER,
            state: "awaiting_response",
          },
        ],
        error: null,
      }))
    }
    throw new Error(`unexpected table: ${table}`)
  })
  createClient.mockResolvedValue({ from, rpc })
  return { taskCalls, rpc, from }
}

const ACTIVE_ADMIN = {
  id: LAYOUT,
  name: "Hana Head",
  role: "editorial_admin",
  state: "active",
}

const NOT_APPROVERS = [
  ["signed out", null],
  ["active staff", { ...ACTIVE_ADMIN, role: "staff" }],
  ["pending", { ...ACTIVE_ADMIN, role: "pending", state: "pending" }],
  ["a deactivated former admin", { ...ACTIVE_ADMIN, state: "deactivated" }],
] as const

describe("getNoReplyForViewer", () => {
  it("sends both filters in the query: awaiting_response slots, inner-joined, on tasks that aren't Done", async () => {
    getCurrentMember.mockResolvedValue(ACTIVE_ADMIN)
    const { taskCalls } = mockRead()

    await getNoReplyForViewer()

    expect(taskCalls).toEqual([
      {
        method: "select",
        args: [
          "id, title, due_at, reference_urls, task_assignments!inner(id, role, member_id, updated_at)",
        ],
      },
      { method: "eq", args: ["task_assignments.state", "awaiting_response"] },
      { method: "neq", args: ["column", "done"] },
      { method: "order", args: ["id"] },
    ])
  })

  it("a head: keeps the tasks whose can_manage is true, longest wait first, with names (Former member once gone), labels and the task's slots", async () => {
    getCurrentMember.mockResolvedValue(ACTIVE_ADMIN)
    const { rpc } = mockRead()

    const rows = await getNoReplyForViewer()

    expect(rpc).toHaveBeenCalledExactlyOnceWith("task_capabilities", {
      ids: [T1, T2, T3],
    })
    expect(rows.map((row) => row.slotId)).toEqual([S1, S2, S3])
    expect(rows[0]).toEqual({
      slotId: S1,
      taskId: T1,
      taskTitle: "Lay out the spread",
      dueAt: "2099-01-01T00:00:00+00:00",
      waitingSince: V1,
      role: "cartoonist",
      roleLabel: "Cartoonist",
      memberName: "Former member",
      referenceUrls: ["https://example.com/ref"],
      deliverables: [],
      taskSlots: [
        {
          id: S1,
          role: "cartoonist",
          memberName: null,
          state: "awaiting_response",
        },
        {
          id: S2,
          role: "layout_artist",
          memberName: "Sam Layout",
          state: "awaiting_response",
        },
      ],
    })
    expect(rows[1].memberName).toBe("Sam Layout")
    expect(rows[1].roleLabel).toBe("Layout Artist")
  })

  it("a top editor: every task kept", async () => {
    getCurrentMember.mockResolvedValue(ACTIVE_ADMIN)
    mockRead({
      capabilities: [
        capabilities(T1, true),
        capabilities(T2, true),
        capabilities(T3, true),
      ],
    })

    const rows = await getNoReplyForViewer()

    // S1 and S4 wait since V1: the slot id breaks the tie.
    expect(rows.map((row) => row.slotId)).toEqual([S1, S4, S2, S3])
  })

  it("a creator who doesn't approve: no task kept, and no names read", async () => {
    getCurrentMember.mockResolvedValue(ACTIVE_ADMIN)
    const { from } = mockRead({
      capabilities: [
        capabilities(T1, false),
        capabilities(T2, false),
        capabilities(T3, false),
      ],
    })

    await expect(getNoReplyForViewer()).resolves.toEqual([])
    expect(from.mock.calls.map(([table]) => table)).toEqual(["tasks"])
  })

  it.each(NOT_APPROVERS)("%s: [] without a query", async (_, member) => {
    getCurrentMember.mockResolvedValue(member)

    await expect(getNoReplyForViewer()).resolves.toEqual([])
    expect(createClient).not.toHaveBeenCalled()
  })

  it.each([
    ["tasks", { tasksError: { message: "boom" } }],
    ["task_capabilities", { capabilitiesError: { message: "boom" } }],
    ["member_directory", { directoryError: { message: "boom" } }],
  ])("throws when reading %s fails", async (name, fixture) => {
    getCurrentMember.mockResolvedValue(ACTIVE_ADMIN)
    mockRead(fixture)

    await expect(getNoReplyForViewer()).rejects.toThrow(
      `getNoReplyForViewer: reading ${name} failed`
    )
  })
})
