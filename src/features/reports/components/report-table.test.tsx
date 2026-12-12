// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import axe from "axe-core"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../actions", () => ({
  openReportFileAction: vi.fn(),
  acceptReportAction: vi.fn(),
  sendBackReportAction: vi.fn(),
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => "/admin/reports",
}))

import type { ReportRow } from "../report-table"
import { ReportTable } from "./report-table"

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
})

afterEach(() => {
  cleanup()
  window.history.replaceState(null, "", "/")
})

const row = (over: Partial<ReportRow> & { key: string }): ReportRow => ({
  reportId: over.key,
  name: `Member ${over.key}`,
  deskId: "layout",
  section: "Layout",
  positions: "Layout Artist",
  status: "submitted",
  fileName: `${over.key}.pdf`,
  fileMime: "application/pdf",
  fileSize: 1000,
  fileVersion: 1,
  uploadedAt: "2026-12-08T05:00:00Z",
  canAccept: false,
  canSendBack: false,
  ...over,
})

const ID = "00000000-0000-4000-8000-000000000001"

const ROWS = [
  row({ key: "a" }),
  row({ key: "b", status: "accepted" }),
  row({
    key: "c",
    reportId: null,
    status: "not_submitted",
    fileName: null,
    fileMime: null,
    fileSize: null,
    fileVersion: null,
    uploadedAt: null,
  }),
]

// No CSS here, so the table and the phone list both render.
const table = () => within(screen.getByRole("table"))

const view = (over: Partial<React.ComponentProps<typeof ReportTable>> = {}) => (
  <ReportTable
    rows={ROWS}
    termText="1st semester 2026-2027"
    page={1}
    pageCount={1}
    prevHref={null}
    nextHref={null}
    empty={null}
    files={ROWS.flatMap((r) =>
      r.reportId && r.fileSize !== null
        ? [{ reportId: r.reportId, fileSize: r.fileSize }]
        : []
    )}
    scopeKey="t|all|all"
    maxBytes={150 * 1024 * 1024}
    zipName="ThePillar_Reports_1stSem_2026-2027.zip"
    {...over}
  />
)

describe("ReportTable", () => {
  it("shows the columns, a badge per row, the upload time in PHT, and Download only where a file is", () => {
    render(view())

    const headers = screen
      .getAllByRole("columnheader")
      .map((header) => header.textContent)
    expect(headers).toEqual([
      "Name",
      "Section",
      "Positions",
      "Status",
      "File",
      "Uploaded (PHT)",
      "Review and download",
    ])
    const first = screen.getByRole("row", { name: /Member a/ })
    expect(within(first).getByText("Dec 8, 1:00 PM")).toBeInTheDocument()
    expect(
      within(first).getByRole("img", { name: "Status: Submitted" })
    ).toBeInTheDocument()
    expect(
      table().getAllByRole("button", { name: /^Download: / })
    ).toHaveLength(2)
    const none = screen.getByRole("row", { name: /Member c/ })
    expect(
      within(none).getByRole("img", { name: "Status: Not submitted" })
    ).toBeInTheDocument()
    expect(within(none).queryByRole("button")).not.toBeInTheDocument()
  })

  it("keeps one tab stop on the rows, and the arrows, Home and End move between rows", async () => {
    const user = userEvent.setup()
    render(view())
    const rows = screen.getAllByRole("row").slice(1)
    expect(rows.map((r) => r.tabIndex)).toEqual([0, -1, -1])

    rows[0].focus()
    await user.keyboard("{ArrowDown}")
    expect(rows[1]).toHaveFocus()
    expect(rows.map((r) => r.tabIndex)).toEqual([-1, 0, -1])
    await user.keyboard("{End}")
    expect(rows[2]).toHaveFocus()
    await user.keyboard("{ArrowDown}")
    expect(rows[2]).toHaveFocus()
    await user.keyboard("{ArrowUp}")
    expect(rows[1]).toHaveFocus()
    await user.keyboard("{Home}")
    expect(rows[0]).toHaveFocus()
  })

  it("remembers the tab stop by row, and falls back to the first row on a new page", async () => {
    const user = userEvent.setup()
    const { rerender } = render(view())
    screen.getAllByRole("row")[2].focus()
    await user.keyboard("{Tab}")

    rerender(view({ rows: [ROWS[1], ROWS[0]] }))
    expect(
      screen
        .getAllByRole("row")
        .slice(1)
        .map((r) => r.tabIndex)
    ).toEqual([0, -1])

    rerender(view({ rows: [row({ key: "x" }), row({ key: "y" })] }))
    expect(
      screen
        .getAllByRole("row")
        .slice(1)
        .map((r) => r.tabIndex)
    ).toEqual([0, -1])
  })

  it("reaches a row's Download with Tab", async () => {
    const user = userEvent.setup()
    render(view())
    screen.getAllByRole("row")[1].focus()

    await user.tab()

    expect(
      table().getByRole("button", { name: "Download: a.pdf" })
    ).toHaveFocus()
  })

  it("does not move row focus from keys pressed inside a Download", async () => {
    const user = userEvent.setup()
    render(view())
    const button = table().getByRole("button", { name: "Download: a.pdf" })
    button.focus()

    await user.keyboard("{ArrowDown}")

    expect(button).toHaveFocus()
  })

  it("lists the same rows for phones, with the file details only where a file is", () => {
    render(view())
    const items = within(
      screen.getByRole("list", { name: "Reports" })
    ).getAllByRole("listitem")
    expect(items).toHaveLength(3)

    const first = within(items[0])
    expect(first.getByText("Member a")).toBeInTheDocument()
    expect(first.getByText("Layout · Layout Artist")).toBeInTheDocument()
    expect(
      first.getByRole("img", { name: "Status: Submitted" })
    ).toBeInTheDocument()
    expect(first.getByText("a.pdf")).toBeInTheDocument()
    expect(first.getByText("Dec 8, 1:00 PM")).toBeInTheDocument()
    expect(
      first.getByRole("button", { name: "Download: a.pdf" })
    ).toBeInTheDocument()

    const none = within(items[2])
    expect(
      none.getByRole("img", { name: "Status: Not submitted" })
    ).toBeInTheDocument()
    expect(none.queryByRole("button")).not.toBeInTheDocument()
  })

  it("links Previous and Next as pages of a URL", () => {
    render(view({ page: 2, pageCount: 3, prevHref: "/p1", nextHref: "/p3" }))

    expect(screen.getByRole("link", { name: "Previous" })).toHaveAttribute(
      "href",
      "/p1"
    )
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute(
      "href",
      "/p3"
    )
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument()
  })

  it("disables Previous on the first page, and shows no pager for one page", () => {
    const { rerender } = render(view({ pageCount: 2, nextHref: "/p2" }))
    expect(
      screen.queryByRole("link", { name: "Previous" })
    ).not.toBeInTheDocument()
    expect(screen.getByText("Previous")).toHaveAttribute(
      "aria-disabled",
      "true"
    )
    rerender(view())
    expect(screen.queryByText("Next")).not.toBeInTheDocument()
  })

  it("shows an empty state with its action in place of the table", () => {
    render(
      view({
        rows: [],
        empty: {
          title: "No reports match these filters.",
          actionLabel: "Show all",
          href: "/admin/reports",
        },
      })
    )

    expect(screen.queryByRole("table")).not.toBeInTheDocument()
    expect(screen.queryByRole("list")).not.toBeInTheDocument()
    expect(
      screen.getByRole("heading", { name: "No reports match these filters." })
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Show all" })).toHaveAttribute(
      "href",
      "/admin/reports"
    )
  })

  it("has no axe violations", async () => {
    const { container } = render(view({ pageCount: 2, nextHref: "/p2" }))
    const results = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    })
    expect(results.violations).toEqual([])
  })

  it("keeps an open review drawer, with its ticks and note, when a refresh empties the list", async () => {
    window.history.replaceState(null, "", `/admin/reports?review=${ID}`)
    const reviewable = [
      row({ key: ID, reportId: ID, canAccept: true, canSendBack: true }),
    ]
    const { rerender } = render(view({ rows: reviewable }))
    const first = await screen.findByRole("checkbox", { name: /^Name/ })
    await userEvent.click(first)
    await userEvent.type(screen.getByLabelText("Note to the member"), " extra")

    rerender(
      view({
        rows: [],
        empty: {
          title: "No reports match these filters.",
          actionLabel: "Show all",
          href: "/admin/reports",
        },
      })
    )

    expect(
      screen.getByText("No reports match these filters.")
    ).toBeInTheDocument()
    expect(screen.getByRole("checkbox", { name: /^Name/ })).toBeChecked()
    expect(
      (screen.getByLabelText("Note to the member") as HTMLTextAreaElement).value
    ).toMatch(/ extra$/)
  })
})
