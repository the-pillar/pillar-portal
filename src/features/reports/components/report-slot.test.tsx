// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const uploader = vi.hoisted(() => vi.fn())

vi.mock("@/features/files", () => ({
  DOCX_TYPE:
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  FileUploader: (props: { label?: string; beside?: React.ReactNode }) => {
    uploader(props)
    return (
      <>
        <button>{props.label ?? "Choose file"}</button>
        {props.beside}
      </>
    )
  },
}))
vi.mock("../actions", () => ({
  finalizeReportUploadAction: vi.fn(),
  openReportFileAction: vi.fn(),
  replaceReportFileAction: vi.fn(),
}))

import type { ReportItem, ReportSlotData } from "../queries"
import { ReportSlot } from "./report-slot"

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const TERM = {
  id: "t",
  academicYear: "2026-2027",
  semester: "1st_sem" as const,
  opensAt: "2026-12-01T00:00:00Z",
  closesAt: "2026-12-15T09:30:00Z",
}
const NOW = new Date("2026-12-10T04:00:00Z")

const ITEM: ReportItem = {
  id: "r",
  semester: "1st_sem",
  academicYear: "2026-2027",
  isCurrentTerm: true,
  status: "submitted",
  fileName: "my report.pdf",
  fileMime: "application/pdf",
  fileVersion: 2,
  fileUploadedAt: "2026-12-02T01:15:00Z",
  note: null,
  canReplace: true,
}

function slot(over: Partial<ReportSlotData> = {}): ReportSlotData {
  return {
    term: TERM,
    current: null,
    earlier: [],
    canCreate: false,
    needsRevision: false,
    ...over,
  }
}

describe("ReportSlot, What's mine", () => {
  it("shows a not-submitted card with the due line and an Upload link to My report", () => {
    render(
      <ReportSlot
        slot={slot({ canCreate: true })}
        mode="whats-mine"
        now={NOW}
      />
    )

    expect(
      screen.getByRole("heading", { level: 2, name: "My report" })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("heading", {
        name: "1st semester report — not submitted yet",
      })
    ).toBeInTheDocument()
    expect(screen.getByText("Due Dec 15, 5:30 PM")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Upload" })).toHaveAttribute(
      "href",
      "/dashboard/report"
    )
  })

  it.each([
    [
      { opensAt: "2026-12-20T00:00:00Z", closesAt: "2026-12-30T00:00:00Z" },
      "Uploads open Dec 20, 8:00 AM.",
    ],
    [{ opensAt: null, closesAt: null }, "Uploads open soon."],
    [
      { opensAt: "2026-12-01T00:00:00Z", closesAt: "2026-12-05T00:00:00Z" },
      "Uploads closed Dec 5. Missed it? Message the Editorial Board.",
    ],
  ])(
    "shows the window line %j when the database offers no upload",
    (window, line) => {
      render(
        <ReportSlot
          slot={slot({ term: { ...TERM, ...window } })}
          mode="whats-mine"
          now={NOW}
        />
      )

      expect(screen.getByText(line)).toBeInTheDocument()
      expect(screen.queryByRole("link", { name: "Upload" })).toBeNull()
    }
  )

  it("says reports open next semester with no term", () => {
    render(
      <ReportSlot slot={slot({ term: null })} mode="whats-mine" now={NOW} />
    )
    expect(
      screen.getByText("Report uploads open next semester.")
    ).toBeInTheDocument()
  })

  it("offers Replace file only when the database says so, and Open file always", () => {
    render(
      <ReportSlot
        slot={slot({ current: { ...ITEM, canReplace: false } })}
        mode="whats-mine"
        now={NOW}
      />
    )
    expect(uploader).not.toHaveBeenCalled()
    expect(
      screen.getByRole("button", { name: /Open file/ })
    ).toBeInTheDocument()
    cleanup()

    render(
      <ReportSlot slot={slot({ current: ITEM })} mode="whats-mine" now={NOW} />
    )
    expect(uploader).toHaveBeenCalledOnce()
    expect(uploader.mock.calls[0][0]).toMatchObject({
      targetId: "r",
      label: "Replace file",
      variant: "button",
      confirm: undefined,
    })
  })

  it("asks first when the report is accepted, in EXPERIENCE's words", () => {
    render(
      <ReportSlot
        slot={slot({ current: { ...ITEM, status: "accepted" } })}
        mode="whats-mine"
        now={NOW}
      />
    )

    expect(uploader.mock.calls[0][0].confirm).toEqual({
      title: "Replace your accepted report?",
      body: "It goes back to waiting for review.",
      action: "Replace file",
    })
  })

  it("names a Word file's action Download", () => {
    render(
      <ReportSlot
        slot={slot({
          current: {
            ...ITEM,
            fileMime:
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          },
        })}
        mode="whats-mine"
        now={NOW}
      />
    )
    expect(screen.getByRole("button", { name: /Download/ })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Open file/ })).toBeNull()
  })

  it("shows a needs-revision card's due line while the window is open, and earlier ones with their year", () => {
    render(
      <ReportSlot
        slot={slot({
          current: { ...ITEM, status: "needs_revision" },
          earlier: [
            {
              ...ITEM,
              id: "old",
              isCurrentTerm: false,
              academicYear: "2025-2026",
              semester: "2nd_sem",
              status: "needs_revision",
            },
          ],
          needsRevision: true,
        })}
        mode="whats-mine"
        now={NOW}
      />
    )

    expect(screen.getByText("Due Dec 15, 5:30 PM")).toBeInTheDocument()
    expect(
      screen.getByRole("heading", { name: "2nd semester 2025-2026 report" })
    ).toBeInTheDocument()
    expect(screen.getAllByText("Due Dec 15, 5:30 PM")).toHaveLength(1)
  })
})

describe("ReportSlot, My report page", () => {
  it("shows the not-submitted card with its deadline above the checklist and uploader", () => {
    render(
      <ReportSlot slot={slot({ canCreate: true })} mode="page" now={NOW} />
    )

    expect(
      screen.getByRole("heading", {
        name: "1st semester report — not submitted yet",
      })
    ).toBeInTheDocument()
    expect(screen.getByText("Due Dec 15, 5:30 PM")).toBeInTheDocument()
    expect(
      screen.getByText("Before you upload, check it has:")
    ).toBeInTheDocument()
    expect(screen.getByText("Name")).toBeInTheDocument()
    expect(uploader.mock.calls[0][0]).not.toHaveProperty("targetId")
    expect(screen.queryByRole("heading", { name: "My report" })).toBeNull()
  })

  it("shows the submitted card with the checklist once, for a replace", () => {
    render(
      <ReportSlot
        slot={slot({
          current: ITEM,
          earlier: [
            {
              ...ITEM,
              id: "old",
              isCurrentTerm: false,
              status: "needs_revision",
            },
          ],
        })}
        mode="page"
        now={NOW}
      />
    )

    expect(
      screen.getByText("Submitted — waiting for review")
    ).toBeInTheDocument()
    expect(
      screen.getAllByText("Before you upload, check it has:")
    ).toHaveLength(1)
  })

  it("omits the checklist when nothing can be uploaded or replaced", () => {
    render(
      <ReportSlot
        slot={slot({ current: { ...ITEM, canReplace: false } })}
        mode="page"
        now={NOW}
      />
    )
    expect(screen.queryByText("Before you upload, check it has:")).toBeNull()
  })

  it("leaves the checklist off What's mine", () => {
    render(
      <ReportSlot slot={slot({ current: ITEM })} mode="whats-mine" now={NOW} />
    )
    expect(screen.queryByText("Before you upload, check it has:")).toBeNull()
  })
})
