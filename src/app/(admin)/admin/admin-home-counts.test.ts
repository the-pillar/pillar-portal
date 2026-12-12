import { afterEach, describe, expect, it, vi } from "vitest"

const {
  countPendingApprovalsForViewer,
  countReviewQueueForViewer,
  getHandedBackForViewer,
  getNoReplyForViewer,
  buildMessengerMessage,
  countReportsToReviewForViewer,
} = vi.hoisted(() => ({
  countPendingApprovalsForViewer: vi.fn(),
  countReviewQueueForViewer: vi.fn(),
  getHandedBackForViewer: vi.fn(),
  getNoReplyForViewer: vi.fn(),
  buildMessengerMessage: vi.fn(() => "the message"),
  countReportsToReviewForViewer: vi.fn(),
}))
vi.mock("@/features/members", () => ({
  countPendingApprovalsForViewer,
  PRODUCTION_ROLE_LABELS: {
    cartoonist: "Cartoonist",
    layout_artist: "Layout Artist",
  },
}))
vi.mock("@/features/tasks", () => ({
  buildMessengerMessage,
  taskHref: (id: string, from: string) =>
    `/dashboard/tasks/${id}?from=${encodeURIComponent(from)}`,
  countReviewQueueForViewer,
  getHandedBackForViewer,
  getNoReplyForViewer,
}))
vi.mock("@/features/reports", () => ({ countReportsToReviewForViewer }))
vi.mock("@/lib/env.client", () => ({
  clientEnv: { NEXT_PUBLIC_SITE_URL: "https://pillar.example" },
}))

import { ADMIN_HOME_COUNTS, waitingAge } from "./admin-home-counts"

afterEach(() => {
  vi.clearAllMocks()
})

const slot = (n: number, title: string, reason: string | null) => ({
  slotId: `00000000-0000-4000-8000-00000000003${n}`,
  slotUpdatedAt: "2026-11-02T02:15:42.123456+00:00",
  taskId: `00000000-0000-4000-8000-00000000002${n}`,
  taskTitle: title,
  dueAt: "2099-01-01T00:00:00+00:00",
  role: "cartoonist",
  roleLabel: "Cartoonist",
  memberId: "00000000-0000-4000-8000-000000000001",
  memberName: "Editor-in-Chief",
  reason,
})

describe("ADMIN_HOME_COUNTS", () => {
  it("is the approvals card, then Needs reassignment, then the review queue's, then Reports to review, then No reply yet, each read through its slice", () => {
    expect(ADMIN_HOME_COUNTS).toEqual([
      {
        id: "pending-approvals",
        label: "Awaiting approval",
        href: "/admin/members",
        family: "progress",
        count: countPendingApprovalsForViewer,
      },
      {
        id: "handed-back",
        label: "Needs reassignment",
        href: "/admin/tasks",
        family: "attention",
        linkLabel: "Reassign in Tasks",
        rows: expect.any(Function),
      },
      {
        id: "review-queue",
        label: "Waiting for your review",
        href: "/admin/tasks",
        family: "progress",
        count: countReviewQueueForViewer,
      },
      {
        id: "reports-to-review",
        label: "Reports to review",
        href: "/admin/reports?status=submitted",
        family: "progress",
        count: countReportsToReviewForViewer,
      },
      {
        id: "no-reply",
        label: "No reply yet",
        href: "/admin/tasks",
        family: "neutral",
        rows: expect.any(Function),
      },
    ])
  })

  it("builds the Needs reassignment rows from one getHandedBackForViewer() read: '<task> · <role> · <previous assignee>', and the reason", async () => {
    getHandedBackForViewer.mockResolvedValue([
      slot(1, "3.7 check (edit) renamed", "Swamped with the issue"),
      slot(2, "test due next week", null),
    ])
    const entry = ADMIN_HOME_COUNTS[1]
    if (!("rows" in entry)) throw new Error("expected a list card")

    await expect(entry.rows()).resolves.toEqual([
      {
        id: "00000000-0000-4000-8000-000000000031",
        text: "3.7 check (edit) renamed · Cartoonist · Editor-in-Chief",
        reason: "Swamped with the issue",
        title: "3.7 check (edit) renamed",
      },
      {
        id: "00000000-0000-4000-8000-000000000032",
        text: "test due next week · Cartoonist · Editor-in-Chief",
        reason: null,
        title: "test due next week",
      },
    ])
    expect(getHandedBackForViewer).toHaveBeenCalledOnce()
  })

  it("gives no rows (so no card) when the viewer has none, and lets a failed read throw", async () => {
    const entry = ADMIN_HOME_COUNTS[1]
    if (!("rows" in entry)) throw new Error("expected a list card")

    getHandedBackForViewer.mockResolvedValue([])
    await expect(entry.rows()).resolves.toEqual([])

    const failure = new Error("getHandedBackForViewer: reading tasks failed")
    getHandedBackForViewer.mockRejectedValue(failure)
    await expect(entry.rows()).rejects.toBe(failure)
  })

  it("builds the No reply yet rows: '<member> · <role> · <task> · <age>', linked to the task from /admin, with the task's message", async () => {
    vi.useFakeTimers()
    // 08:00 PHT on 2026-11-29.
    vi.setSystemTime(new Date("2026-11-29T00:00:00Z"))
    try {
      getNoReplyForViewer.mockResolvedValue([
        {
          slotId: "s1",
          taskId: "t1",
          taskTitle: "Draw the strip",
          dueAt: "2099-01-01T00:00:00+00:00",
          // 11 PM PHT yesterday.
          waitingSince: "2026-11-28T15:00:00+00:00",
          role: "cartoonist",
          roleLabel: "Cartoonist",
          memberName: "Sam",
          referenceUrls: ["https://example.com/ref"],
          deliverables: [],
          taskSlots: [
            {
              id: "s1",
              role: "cartoonist",
              memberName: "Sam",
              state: "awaiting_response",
            },
            {
              id: "s2",
              role: "layout_artist",
              memberName: "Lee",
              state: "accepted",
            },
          ],
        },
      ])
      const entry = ADMIN_HOME_COUNTS[4]
      if (!("rows" in entry)) throw new Error("expected a list card")
      expect("linkLabel" in entry).toBe(false)

      const [row] = await entry.rows()

      expect(row).toMatchObject({
        id: "s1",
        text: "Sam · Cartoonist · Draw the strip · 1 day",
        reason: null,
        href: "/dashboard/tasks/t1?from=%2Fadmin",
        copyLabel: "Draw the strip",
        title: "Draw the strip",
      })
      expect(row.message).toBe("the message")
      // The message lists the task's slots as they stand, with its links.
      expect(buildMessengerMessage).toHaveBeenCalledExactlyOnceWith(
        {
          id: "t1",
          title: "Draw the strip",
          slots: [
            {
              role: "cartoonist",
              memberName: "Sam",
              state: "awaiting_response",
            },
            { role: "layout_artist", memberName: "Lee", state: "accepted" },
          ],
          dueAt: "2099-01-01T00:00:00+00:00",
          referenceUrls: ["https://example.com/ref"],
          deliverables: [],
        },
        "https://pillar.example",
        expect.objectContaining({ cartoonist: "Cartoonist" })
      )
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("waitingAge", () => {
  const now = new Date("2026-11-29T00:00:00Z")

  it.each([
    ["2026-11-29T00:00:00Z", "today"],
    ["2026-11-28T16:30:00Z", "today"],
    ["2026-11-28T15:00:00Z", "1 day"],
    ["2026-11-26T01:00:00Z", "3 days"],
  ])("reads %s as %s, by PHT calendar days", (since, text) => {
    expect(waitingAge(since, now)).toBe(text)
  })
})
