import type { ReactElement } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const {
  getCurrentTerm,
  getReportStorage,
  recordErrorEvent,
  requireAdmin,
  windowStatus,
  ReportsTableSection,
  SemesterSettings,
  StorageMeter,
} = vi.hoisted(() => ({
  getCurrentTerm: vi.fn(),
  getReportStorage: vi.fn(),
  recordErrorEvent: vi.fn(),
  requireAdmin: vi.fn(),
  windowStatus: vi.fn(
    (...[opensAt, closesAt]: [string | null, string | null, Date]) =>
      opensAt && closesAt ? "[status]" : null
  ),
  ReportsTableSection: vi.fn(() => null),
  SemesterSettings: vi.fn(
    ({ children }: { defaultOpen: boolean; children: unknown }) => children
  ),
  StorageMeter: vi.fn(() => null),
}))

vi.mock("@/features/reports", () => ({
  getCurrentTerm,
  getReportStorage,
  formatWindowTime: (instant: string) => `<${instant}>`,
  termLabel: (t: { academicYear: string; semester: string }) =>
    `${t.semester} ${t.academicYear}`,
  windowStatus,
  ReportsTableSection,
  SemesterSettings,
  StorageMeter,
  ReportWindowForm: () => "[window form]",
  StartSemesterForm: () => "[start form]",
}))
vi.mock("next/server", () => ({
  after: (callback: () => unknown) => void callback(),
}))
vi.mock("@/lib/record-error-event", () => ({ recordErrorEvent }))
vi.mock("../../require-admin", () => ({ requireAdmin }))

import AdminReportsPage, { metadata } from "./page"

beforeEach(() => {
  getReportStorage.mockResolvedValue(null)
})

afterEach(() => {
  vi.clearAllMocks()
})

const search = (params: Record<string, string> = {}) =>
  ({ searchParams: Promise.resolve(params) }) as never

type El = ReactElement<{ children?: unknown } & Record<string, unknown>>

// Flattens a rendered element tree to its text.
function textOf(node: unknown): string {
  if (node === null || node === undefined || typeof node === "boolean")
    return ""
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(" ")
  const element = node as El
  // The mocked components are plain functions: render them (an async one
  // renders to a promise, which has no text).
  if (typeof element.type === "function") {
    return textOf((element.type as (props: unknown) => unknown)(element.props))
  }
  return textOf(element.props?.children)
}

// Every element in the tree, depth first, without rendering components.
function walk(node: unknown, out: El[] = []): El[] {
  if (Array.isArray(node)) node.forEach((child) => walk(child, out))
  else if (node && typeof node === "object" && "props" in node) {
    out.push(node as El)
    walk((node as El).props.children, out)
  }
  return out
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

    await expect(AdminReportsPage(search())).rejects.toThrow("redirect")
    expect(getCurrentTerm).not.toHaveBeenCalled()
    expect(ReportsTableSection).not.toHaveBeenCalled()
  })

  it("shows the current term, its window and the settings", async () => {
    requireAdmin.mockResolvedValue({ id: "me" })
    getCurrentTerm.mockResolvedValue(TERM)

    const text = textOf(await AdminReportsPage(search()))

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

  it("collapses the settings while a window is set, opens them when not", async () => {
    requireAdmin.mockResolvedValue({ id: "me" })
    getCurrentTerm.mockResolvedValue(TERM)
    const set = walk(await AdminReportsPage(search())).find(
      (el) => el.type === SemesterSettings
    )
    expect(set?.props.defaultOpen).toBe(false)

    getCurrentTerm.mockResolvedValue({ ...TERM, opensAt: null, closesAt: null })
    const unset = walk(await AdminReportsPage(search())).find(
      (el) => el.type === SemesterSettings
    )
    expect(unset?.props.defaultOpen).toBe(true)
  })

  it("says when the window is not set", async () => {
    requireAdmin.mockResolvedValue({ id: "me" })
    getCurrentTerm.mockResolvedValue({ ...TERM, opensAt: null, closesAt: null })

    const text = textOf(await AdminReportsPage(search()))
    expect(text).toContain("Collection window not set — uploads stay closed.")
    expect(text).not.toContain("[status]")
  })

  it("hands the table the URL's filters and the viewer", async () => {
    requireAdmin.mockResolvedValue({ id: "me" })
    getCurrentTerm.mockResolvedValue(TERM)

    const table = walk(
      await AdminReportsPage(search({ status: "submitted" }))
    ).find((el) => el.type === ReportsTableSection)
    expect(table?.props).toMatchObject({
      params: { status: "submitted" },
      viewerId: "me",
    })
  })

  it("with no term, shows only the start form and no table", async () => {
    requireAdmin.mockResolvedValue({ id: "me" })
    getCurrentTerm.mockResolvedValue(null)

    const tree = await AdminReportsPage(search())
    const text = textOf(tree)

    expect(text).toContain("No semester started yet.")
    expect(text).toContain("[start form]")
    expect(text).not.toContain("[window form]")
    expect(walk(tree).some((el) => el.type === ReportsTableSection)).toBe(false)
  })
})

describe("the storage meter beside the title", () => {
  async function slot() {
    requireAdmin.mockResolvedValue({ id: "me" })
    getCurrentTerm.mockResolvedValue(null)
    const tree = await AdminReportsPage(search())
    const suspense = walk(tree).find(
      (el) =>
        typeof el.type === "function" && el.type.name === "StorageMeterSlot"
    )
    return (await (suspense?.type as () => Promise<El | null>)()) ?? null
  }

  it("shows the meter from the storage read", async () => {
    const storage = { usedBytes: 1 }
    getReportStorage.mockResolvedValue(storage)

    const meter = await slot()
    expect(meter?.type).toBe(StorageMeter)
    expect(meter?.props).toMatchObject({ storage })
  })

  it("records a failed read and leaves the meter out", async () => {
    const failure = new Error("rpc failed")
    getReportStorage.mockRejectedValue(failure)

    expect(await slot()).toBeNull()
    expect(recordErrorEvent).toHaveBeenCalledWith(failure, {
      route: "render (admin)/admin/reports",
    })
  })
})
