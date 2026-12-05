import type { ReactElement } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { canCreateReport, getCurrentTerm, getMyReport, requireActiveMember } =
  vi.hoisted(() => ({
    canCreateReport: vi.fn(),
    getCurrentTerm: vi.fn(),
    getMyReport: vi.fn(),
    requireActiveMember: vi.fn(),
  }))

vi.mock("@/features/members", () => ({ requireActiveMember }))
vi.mock("@/features/files", () => ({
  FileUploader: () => "[uploader]",
}))
vi.mock("@/features/reports", () => ({
  canCreateReport,
  finalizeReportUploadAction: vi.fn(),
  getCurrentTerm,
  getMyReport,
  termLabel: (t: { semester: string }) => `[${t.semester}]`,
}))

import ReportPage, { metadata } from "./page"

// Flattens a rendered element tree to its text, awaiting async components and
// rendering plain function components.
async function textOf(node: unknown): Promise<string> {
  if (node === null || node === undefined || typeof node === "boolean")
    return ""
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) {
    return (await Promise.all(node.map(textOf))).join(" ")
  }
  const element = node as ReactElement<{ children?: unknown }>
  if (typeof element.type === "function") {
    return textOf(
      await (element.type as (props: unknown) => unknown)(element.props)
    )
  }
  return textOf(element.props?.children)
}

const NOW = new Date("2026-12-10T04:00:00Z")
const TERM = {
  id: "t",
  academicYear: "2026-2027",
  semester: "1st_sem",
  opensAt: "2026-12-01T00:00:00Z",
  closesAt: "2026-12-15T09:30:00Z",
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW })
  requireActiveMember.mockResolvedValue({ id: "m" })
  getCurrentTerm.mockResolvedValue(TERM)
  getMyReport.mockResolvedValue(null)
  canCreateReport.mockResolvedValue(false)
})

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe("My report page", () => {
  it("is titled My report", () => {
    expect(metadata).toEqual({ title: "My report" })
  })

  it("checks the member first", async () => {
    requireActiveMember.mockRejectedValue(new Error("redirect"))
    await expect(ReportPage()).rejects.toThrow("redirect")
    expect(getCurrentTerm).not.toHaveBeenCalled()
  })

  it("says reports open next semester when there is no term", async () => {
    getCurrentTerm.mockResolvedValue(null)
    const text = await textOf(await ReportPage())
    expect(text).toContain("My report")
    expect(text).toContain("Report uploads open next semester.")
    expect(text).not.toContain("[uploader]")
  })

  it("shows the checklist and the uploader when the database offers it", async () => {
    canCreateReport.mockResolvedValue(true)
    const text = await textOf(await ReportPage())

    expect(text).toContain("Before you upload, check it has:")
    for (const item of [
      "Name",
      "Position",
      'Signature (your own, under "Prepared by")',
      "At least 3 tasks each month",
      "Proof for each output (a link or a screenshot)",
    ]) {
      expect(text).toContain(item)
    }
    expect(text).toContain("[uploader]")
    expect(getMyReport).toHaveBeenCalledWith("t", "m")
  })

  it("shows Submitted and the file name, with no uploader", async () => {
    getMyReport.mockResolvedValue({ fileName: "my report.pdf" })
    canCreateReport.mockResolvedValue(false)
    const text = await textOf(await ReportPage())

    expect(text).toContain("Submitted — waiting for review")
    expect(text).toContain("my report.pdf")
    expect(text).not.toContain("[uploader]")
  })

  it("says uploads open soon while the window is unset", async () => {
    getCurrentTerm.mockResolvedValue({ ...TERM, opensAt: null, closesAt: null })
    expect(await textOf(await ReportPage())).toContain("Uploads open soon.")
  })

  it("names when uploads open, in Philippine time", async () => {
    vi.setSystemTime(new Date("2026-11-20T00:00:00Z"))
    expect(await textOf(await ReportPage())).toContain(
      "Uploads open Dec 1, 8:00 AM."
    )
  })

  it("names when uploads closed and who to message", async () => {
    vi.setSystemTime(new Date("2026-12-20T00:00:00Z"))
    expect(await textOf(await ReportPage())).toContain(
      "Uploads closed Dec 15. Missed it? Message the Editorial Board."
    )
  })
})
