import type { ReactElement } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

const { getCurrentTerm, requireAdmin, windowStatus } = vi.hoisted(() => ({
  getCurrentTerm: vi.fn(),
  requireAdmin: vi.fn(),
  windowStatus: vi.fn(
    (...[opensAt, closesAt]: [string | null, string | null, Date]) =>
      opensAt && closesAt ? "[status]" : null
  ),
}))

vi.mock("@/features/reports", () => ({
  getCurrentTerm,
  formatWindowTime: (instant: string) => `<${instant}>`,
  termLabel: (t: { academicYear: string; semester: string }) =>
    `${t.semester} ${t.academicYear}`,
  windowStatus,
  ReportWindowForm: () => "[window form]",
  StartSemesterForm: () => "[start form]",
}))
vi.mock("../../require-admin", () => ({ requireAdmin }))

import AdminReportsPage, { metadata } from "./page"

afterEach(() => {
  vi.clearAllMocks()
})

// Flattens a rendered element tree to its text.
function textOf(node: unknown): string {
  if (node === null || node === undefined || typeof node === "boolean")
    return ""
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(" ")
  const element = node as ReactElement<{ children?: unknown }>
  // The mocked forms are plain function components: render them.
  if (typeof element.type === "function") {
    return textOf((element.type as (props: unknown) => unknown)(element.props))
  }
  return textOf(element.props?.children)
}

const TERM = {
  id: "t",
  academicYear: "2026-2027",
  semester: "1st_sem",
  opensAt: "2026-12-01T00:00:00Z",
  closesAt: "2026-12-15T09:30:00Z",
}

describe("AdminReportsPage", () => {
  it("is titled Reports", () => {
    expect(metadata).toEqual({ title: "Reports" })
  })

  it("checks for an admin before reading", async () => {
    requireAdmin.mockRejectedValue(new Error("redirect"))

    await expect(AdminReportsPage()).rejects.toThrow("redirect")
    expect(getCurrentTerm).not.toHaveBeenCalled()
  })

  it("shows the current term and its window", async () => {
    requireAdmin.mockResolvedValue({})
    getCurrentTerm.mockResolvedValue(TERM)

    const text = textOf(await AdminReportsPage())

    expect(text).toContain("Reports")
    expect(text).toContain("Collection window")
    expect(text).toContain("Start new semester")
    expect(text).toContain("[window form]")
    expect(text).toContain("[start form]")
    expect(text).toContain("[status]")
    expect(windowStatus).toHaveBeenCalledWith(
      TERM.opensAt,
      TERM.closesAt,
      expect.any(Date)
    )
    expect(text).toContain("1st_sem 2026-2027")
    expect(text).toContain(
      "Opens <2026-12-01T00:00:00Z> · Closes <2026-12-15T09:30:00Z>"
    )
  })

  it("says when the window is not set", async () => {
    requireAdmin.mockResolvedValue({})
    getCurrentTerm.mockResolvedValue({ ...TERM, opensAt: null, closesAt: null })

    const text = textOf(await AdminReportsPage())
    expect(text).toContain("Collection window not set — uploads stay closed.")
    expect(text).not.toContain("[status]")
  })

  it("with no term, shows only the start form", async () => {
    requireAdmin.mockResolvedValue({})
    getCurrentTerm.mockResolvedValue(null)

    const text = textOf(await AdminReportsPage())

    expect(text).toContain("No semester started yet.")
    expect(text).not.toContain("Current semester")
    expect(text).toContain("[start form]")
    expect(text).not.toContain("[window form]")
  })
})
