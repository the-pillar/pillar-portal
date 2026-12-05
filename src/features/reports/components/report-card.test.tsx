// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import type { ReportItem } from "../queries"
import { ReportCard } from "./report-card"

afterEach(cleanup)

const ITEM: ReportItem = {
  id: "r",
  semester: "1st_sem",
  academicYear: "2026-2027",
  isCurrentTerm: true,
  status: "submitted",
  fileName: "my report.pdf",
  fileMime: "application/pdf",
  fileVersion: 1,
  fileUploadedAt: "2026-12-02T01:15:00Z",
  note: null,
  canReplace: true,
}

function card(over: Partial<ReportItem> | null, extra: object = {}) {
  render(
    <ReportCard
      semester="1st_sem"
      academicYear="2026-2027"
      earlierTerm={false}
      item={over === null ? null : { ...ITEM, ...over }}
      dueLine={null}
      {...extra}
    />
  )
}

describe("ReportCard", () => {
  it("is neutral, not alarming, with no report", () => {
    card(null, { dueLine: "Due Dec 15, 5:30 PM (last day)" })

    expect(
      screen.getByRole("heading", {
        name: "1st semester report — not submitted yet",
      })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("img", { name: "Status: Not submitted" })
    ).toHaveAttribute("data-family", "neutral")
    expect(
      screen.getByText("Due Dec 15, 5:30 PM (last day)")
    ).toBeInTheDocument()
  })

  it.each([
    ["submitted", "Submitted", "progress", "Submitted — waiting for review"],
    [
      "accepted",
      "Accepted",
      "positive",
      "Accepted. You're done for this semester.",
    ],
    ["needs_revision", "Needs revision", "attention", null],
  ] as const)(
    "shows %s with its badge family and line",
    (status, label, family, line) => {
      card({ status })

      expect(
        screen.getByRole("img", { name: `Status: ${label}` })
      ).toHaveAttribute("data-family", family)
      if (line) expect(screen.getByText(line)).toBeInTheDocument()
      expect(screen.getByText(/Uploaded Dec 2, 9:15 AM/)).toHaveTextContent(
        "Uploaded Dec 2, 9:15 AM · my report.pdf"
      )
    }
  )

  it("adds the school year to an earlier term's title", () => {
    card({ status: "needs_revision" }, { earlierTerm: true })

    expect(
      screen.getByRole("heading", { name: "1st semester 2026-2027 report" })
    ).toBeInTheDocument()
  })

  it("shows the revision note with who sent it back and when", () => {
    card({
      status: "needs_revision",
      note: {
        text: "Missing: signature on page 2",
        byName: "Mara Cruz",
        at: "2026-12-03T01:00:00Z",
      },
    })

    expect(screen.getByText("Missing: signature on page 2")).toBeInTheDocument()
    expect(screen.getByText(/Mara Cruz/)).toHaveTextContent(
      "Sent back by Mara Cruz · Dec 3"
    )
  })

  it("renders the caller's actions", () => {
    card({}, { children: <button>Replace file</button> })
    expect(
      screen.getByRole("button", { name: "Replace file" })
    ).toBeInTheDocument()
  })
})
