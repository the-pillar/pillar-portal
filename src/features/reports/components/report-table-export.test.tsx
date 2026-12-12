// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }))

vi.mock("../actions", () => ({
  openReportFileAction: vi.fn(),
  acceptReportAction: vi.fn(),
  sendBackReportAction: vi.fn(),
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/admin/reports",
}))
vi.mock("@/components/ui/toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: toastError }),
}))

import type { ReportRow } from "../report-table"
import { ReportTable } from "./report-table"

const MB = 1024 * 1024
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`

const row = (n: number, over: Partial<ReportRow> = {}): ReportRow => ({
  key: id(n),
  reportId: id(n),
  name: `Member ${n}`,
  deskId: "layout",
  section: "Layout",
  positions: "Layout Artist",
  status: "submitted",
  fileName: `${n}.pdf`,
  fileMime: "application/pdf",
  fileSize: MB,
  fileVersion: 1,
  uploadedAt: "2026-12-08T05:00:00Z",
  canAccept: false,
  canSendBack: false,
  ...over,
})

const NOT_SUBMITTED = row(3, {
  reportId: null,
  status: "not_submitted",
  fileName: null,
  fileMime: null,
  fileSize: null,
  fileVersion: null,
  uploadedAt: null,
})
const ROWS = [row(1), row(2), NOT_SUBMITTED]
// Report 4 is on page 2: not among `rows`, but among the filtered files.
const FILES = [
  { reportId: id(1), fileSize: MB },
  { reportId: id(2), fileSize: MB },
  { reportId: id(4), fileSize: MB },
]

const view = (over: Partial<React.ComponentProps<typeof ReportTable>> = {}) => (
  <ReportTable
    rows={ROWS}
    termText="1st semester 2026-2027"
    page={1}
    pageCount={2}
    prevHref={null}
    nextHref="/admin/reports?page=2"
    empty={null}
    files={FILES}
    scopeKey="t|all|all"
    maxBytes={150 * MB}
    zipName="ThePillar_Reports_1stSem_2026-2027.zip"
    {...over}
  />
)

const exportButton = () =>
  screen.getByRole("button", { name: /Export Selected \(\.ZIP\)|Preparing/ })

beforeEach(() => {
  vi.clearAllMocks()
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
  vi.unstubAllGlobals()
})

describe("Export Selected", () => {
  it("is disabled with nothing selected, and has no checkbox on a row without a file", () => {
    render(view())
    expect(exportButton()).toHaveAttribute("aria-disabled", "true")
    expect(screen.getByText("0 selected")).toBeInTheDocument()
    expect(
      screen.queryByRole("checkbox", { name: "Select Member 3's report" })
    ).not.toBeInTheDocument()
    // One per row with a file, in the table and again in the phone list.
    expect(
      screen.getAllByRole("checkbox", { name: "Select Member 1's report" })
    ).toHaveLength(2)
  })

  it("selects every filtered row with a file, across pages, and clears", async () => {
    const user = userEvent.setup()
    render(view())
    const all = screen.getByRole("checkbox", { name: "Select all 3 reports" })
    await user.click(all)
    expect(screen.getByText("3 selected")).toBeInTheDocument()
    expect(all).toBeChecked()
    expect(exportButton()).not.toHaveAttribute("aria-disabled")

    await user.click(all)
    expect(screen.getByText("0 selected")).toBeInTheDocument()
  })

  it("keeps the selection through a page change and a refresh, drops a row that left, and clears when a filter changes", async () => {
    const user = userEvent.setup()
    const { rerender } = render(view())
    await user.click(
      screen.getByRole("checkbox", { name: "Select all 3 reports" })
    )

    // Page 2: other rows, same filters.
    rerender(view({ rows: [row(4)], page: 2 }))
    expect(screen.getByText("3 selected")).toBeInTheDocument()
    expect(
      screen.getAllByRole("checkbox", { name: "Select Member 4's report" })[0]
    ).toBeChecked()

    // A refresh in which report 2 is gone.
    rerender(view({ files: [FILES[0]!, FILES[2]!] }))
    expect(screen.getByText("2 selected")).toBeInTheDocument()
    // Report 2 returns under the same scope: unselected.
    rerender(view())
    expect(screen.getByText("2 selected")).toBeInTheDocument()
    expect(
      screen.getAllByRole("checkbox", { name: "Select Member 2's report" })[0]
    ).not.toBeChecked()

    // The status chip changed.
    rerender(view({ scopeKey: "t|all|accepted" }))
    expect(screen.getByText("0 selected")).toBeInTheDocument()
    // And coming back doesn't resurrect it.
    rerender(view())
    expect(screen.getByText("0 selected")).toBeInTheDocument()
  })

  it("toggles the focused row on Space, keeps focus, and never scrolls on a row without a file", async () => {
    const user = userEvent.setup()
    render(view())
    const rowEl = screen.getAllByRole("row")[1]!
    rowEl.focus()
    await user.keyboard(" ")
    expect(screen.getByText("1 selected")).toBeInTheDocument()
    expect(rowEl).toHaveFocus()
    await user.keyboard(" ")
    expect(screen.getByText("0 selected")).toBeInTheDocument()

    const bare = screen.getAllByRole("row")[3]!
    bare.focus()
    const event = new KeyboardEvent("keydown", {
      key: " ",
      bubbles: true,
      cancelable: true,
    })
    bare.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(screen.getByText("0 selected")).toBeInTheDocument()
  })

  it("explains and blocks a selection over 100 files", async () => {
    const user = userEvent.setup()
    const files = Array.from({ length: 130 }, (_, i) => ({
      reportId: `00000000-0000-4000-8000-${String(i + 100).padStart(12, "0")}`,
      fileSize: 1,
    }))
    render(view({ files }))
    await user.click(
      screen.getByRole("checkbox", { name: "Select all 130 reports" })
    )
    expect(
      screen.getByText("Select up to 100 files per export")
    ).toBeInTheDocument()
    expect(exportButton()).toHaveAttribute("aria-disabled", "true")
    expect(exportButton()).toHaveAccessibleDescription(
      "Select up to 100 files per export"
    )
  })

  it("explains and blocks a selection over the byte cap", async () => {
    const user = userEvent.setup()
    render(
      view({
        files: [
          { reportId: id(1), fileSize: 76 * MB },
          { reportId: id(2), fileSize: 75.2 * MB },
        ],
      })
    )
    await user.click(
      screen.getByRole("checkbox", { name: "Select all 2 reports" })
    )
    expect(
      screen.getByText("That's 151.2 MB — export at most 150 MB at a time.")
    ).toBeInTheDocument()
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    await user.click(exportButton())
    expect(fetchMock).not.toHaveBeenCalled()
  })

  describe("the request", () => {
    function zipBlob(whole: boolean) {
      const bytes = new Uint8Array(40)
      if (whole) bytes.set([0x50, 0x4b, 0x05, 0x06], 18)
      return bytes
    }

    beforeEach(() => {
      vi.stubGlobal(
        "URL",
        Object.assign(URL, {
          createObjectURL: vi.fn(() => "blob:x"),
          revokeObjectURL: vi.fn(),
        })
      )
    })

    it("posts the selected ids, shows Preparing while it runs, ignores a second click, and saves a whole ZIP", async () => {
      const user = userEvent.setup()
      let finish!: (response: Response) => void
      const fetchMock = vi.fn(
        () => new Promise<Response>((resolve) => (finish = resolve))
      )
      vi.stubGlobal("fetch", fetchMock)
      const click = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(() => {})

      render(view())
      await user.click(
        screen.getByRole("checkbox", { name: "Select all 3 reports" })
      )
      await user.click(exportButton())
      expect(
        await screen.findByRole("button", { name: "Preparing 3 files…" })
      ).toBeInTheDocument()
      await user.click(exportButton())
      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [url, init] = fetchMock.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ]
      expect(url).toBe("/api/reports/export")
      expect(init.method).toBe("POST")
      expect(JSON.parse(init.body as string)).toEqual({
        ids: [id(1), id(2), id(4)],
      })

      // The label counts the files being exported, not a selection changed since.
      await user.click(
        screen.getAllByRole("checkbox", { name: /^Select .*'s report$/ })[0]!
      )
      expect(screen.getByText("2 selected")).toBeInTheDocument()
      expect(
        screen.getByRole("button", { name: "Preparing 3 files…" })
      ).toBeInTheDocument()

      finish(new Response(zipBlob(true)))
      await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
      expect(toastError).not.toHaveBeenCalled()
      expect(
        screen.getByRole("button", { name: "Export Selected (.ZIP)" })
      ).toBeInTheDocument()
      click.mockRestore()
    })

    it.each([
      ["a refusal", () => new Response("{}", { status: 422 })],
      ["a ZIP cut short", () => new Response(zipBlob(false))],
    ])(
      "shows the failure toast and saves nothing for %s",
      async (_label, make) => {
        const user = userEvent.setup()
        vi.stubGlobal(
          "fetch",
          vi.fn(async () => make())
        )
        const click = vi
          .spyOn(HTMLAnchorElement.prototype, "click")
          .mockImplementation(() => {})
        render(view())
        await user.click(
          screen.getByRole("checkbox", { name: "Select all 3 reports" })
        )
        await user.click(exportButton())
        await waitFor(() =>
          expect(toastError).toHaveBeenCalledWith(
            "Export failed — try again, or export fewer files."
          )
        )
        expect(click).not.toHaveBeenCalled()
        click.mockRestore()
      }
    )

    it("keeps the busy state when the list empties, and aborts, saving and toasting nothing, on unmount", async () => {
      const user = userEvent.setup()
      let signal!: AbortSignal
      const fetchMock = vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            signal = init.signal as AbortSignal
            signal.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError"))
            )
          })
      )
      vi.stubGlobal("fetch", fetchMock)
      const click = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(() => {})
      const { rerender, unmount } = render(view())
      await user.click(
        screen.getByRole("checkbox", { name: "Select all 3 reports" })
      )
      await user.click(exportButton())
      await screen.findByRole("button", { name: "Preparing 3 files…" })

      rerender(
        view({
          rows: [],
          files: [],
          empty: { title: "Nothing", actionLabel: "Reset", href: "/x" },
        })
      )
      const busy = screen.getByRole("button", { name: "Preparing 3 files…" })
      await user.click(busy)
      expect(fetchMock).toHaveBeenCalledTimes(1)

      unmount()
      expect(signal.aborted).toBe(true)
      await new Promise((resolve) => setTimeout(resolve, 10))
      expect(toastError).not.toHaveBeenCalled()
      expect(click).not.toHaveBeenCalled()
      click.mockRestore()
    })

    it("hides the bar while the list is empty and nothing runs", () => {
      render(
        view({
          rows: [],
          files: [],
          empty: { title: "Nothing", actionLabel: "Reset", href: "/x" },
        })
      )
      expect(
        screen.queryByRole("button", { name: "Export Selected (.ZIP)" })
      ).not.toBeInTheDocument()
    })

    it("shows the failure toast when the network fails", async () => {
      const user = userEvent.setup()
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => Promise.reject(new TypeError("net")))
      )
      render(view())
      await user.click(
        screen.getByRole("checkbox", { name: "Select all 3 reports" })
      )
      await user.click(exportButton())
      await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1))
    })
  })
})
