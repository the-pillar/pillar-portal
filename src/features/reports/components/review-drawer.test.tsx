// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import axe from "axe-core"
import { useSyncExternalStore } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const {
  acceptReportAction,
  sendBackReportAction,
  toastSuccess,
  toastError,
  refresh,
} = vi.hoisted(() => ({
  acceptReportAction: vi.fn(),
  sendBackReportAction: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  refresh: vi.fn(),
}))

vi.mock("../actions", () => ({
  acceptReportAction,
  sendBackReportAction,
  openReportFileAction: vi.fn(),
}))
// The URL the component reads is the real one jsdom holds; the history
// writers below tell it when it changed.
vi.mock("next/navigation", () => {
  const subscribe = (callback: () => void) => {
    window.addEventListener("urlchange", callback)
    window.addEventListener("popstate", callback)
    return () => {
      window.removeEventListener("urlchange", callback)
      window.removeEventListener("popstate", callback)
    }
  }
  return {
    useRouter: () => ({ push: vi.fn(), refresh }),
    useSearchParams: () => {
      const query = useSyncExternalStore(
        subscribe,
        () => window.location.search,
        () => ""
      )
      return new URLSearchParams(query)
    },
    usePathname: () =>
      useSyncExternalStore(
        subscribe,
        () => window.location.pathname,
        () => "/"
      ),
  }
})
vi.mock("@/components/ui/toast", () => ({
  toast: Object.assign(vi.fn(), { success: toastSuccess, error: toastError }),
}))

import type { ReportRow } from "../report-table"
import { ReviewButton } from "./review-button"
import { ReviewDrawer } from "./review-drawer"

const ID = "00000000-0000-4000-8000-000000000001"

const row = (over: Partial<ReportRow> = {}): ReportRow => ({
  key: ID,
  reportId: ID,
  name: "Ana Cruz",
  deskId: "layout",
  section: "Layout",
  positions: "Layout Artist",
  status: "submitted",
  fileName: "ana.pdf",
  fileMime: "application/pdf",
  fileSize: 1000,
  fileVersion: 1,
  uploadedAt: "2026-12-08T05:00:00Z",
  canAccept: true,
  canSendBack: true,
  ...over,
})

let restore: (() => void) | undefined

beforeEach(() => {
  // The checkbox measures itself with a ResizeObserver, which jsdom lacks.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.setPointerCapture ??= () => {}
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
  window.history.replaceState(null, "", "/admin/reports?status=submitted")
  const push = window.history.pushState.bind(window.history)
  const replace = window.history.replaceState.bind(window.history)
  window.history.pushState = (...args) => {
    push(...args)
    window.dispatchEvent(new Event("urlchange"))
  }
  window.history.replaceState = (...args) => {
    replace(...args)
    window.dispatchEvent(new Event("urlchange"))
  }
  restore = () => {
    window.history.pushState = push
    window.history.replaceState = replace
  }
})

afterEach(() => {
  cleanup()
  restore?.()
  vi.clearAllMocks()
})

function setup(rows: ReportRow[] = [row()]) {
  const ui = (current: ReportRow[]) => (
    <>
      <h1>Reports</h1>
      {current.map((r) => (
        <ReviewButton key={r.key} row={r} />
      ))}
      <ReviewDrawer rows={current} termText="1st semester 2026-2027" />
    </>
  )
  const view = render(ui(rows))
  return { ...view, again: (next: ReportRow[]) => view.rerender(ui(next)) }
}

const dialog = () => screen.findByRole("dialog")
const open = async () => {
  await userEvent.click(
    screen.getByRole("button", { name: "Review Ana Cruz's report" })
  )
  return dialog()
}
const note = () =>
  screen.getByLabelText("Note to the member") as HTMLTextAreaElement

describe("ReviewButton", () => {
  it("is offered only where the database offers Accept or Send back", () => {
    setup([row({ canAccept: false, canSendBack: false })])
    expect(screen.queryByRole("button", { name: /Review/ })).toBeNull()
  })

  it("opens the drawer through the URL", async () => {
    setup()
    await open()
    expect(window.location.search).toBe(`?status=submitted&review=${ID}`)
  })
})

describe("ReviewDrawer", () => {
  it("shows the member, semester, status, file and checklist, with the positions beside Position", async () => {
    setup()
    const panel = await open()

    expect(within(panel).getByText("Ana Cruz")).toBeInTheDocument()
    expect(
      within(panel).getByText("1st semester 2026-2027")
    ).toBeInTheDocument()
    expect(
      within(panel).getByRole("img", { name: "Status: Submitted" })
    ).toBeInTheDocument()
    expect(
      within(panel).getByRole("button", { name: "Open file: ana.pdf" })
    ).toBeInTheDocument()
    expect(within(panel).getAllByRole("checkbox")).toHaveLength(5)
    expect(
      within(panel).getByText(
        'Signature (the member\'s own, under "Prepared by")'
      )
    ).toBeInTheDocument()
    expect(
      within(panel).getByText("On record: Layout Artist")
    ).toBeInTheDocument()
    expect(
      within(panel).getByRole("button", { name: "Accept anyway" })
    ).toBeInTheDocument()
  })

  it("offers Download for a Word file", async () => {
    setup([
      row({
        fileMime:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        fileName: "ana.docx",
      }),
    ])
    const panel = await open()
    expect(
      within(panel).getByRole("button", { name: "Download: ana.docx" })
    ).toBeInTheDocument()
  })

  it("starts the note as the missing items and follows the ticks, keeping added text", async () => {
    setup()
    await open()
    expect(note().value).toBe(
      "Missing: name, position, signature, at least 3 tasks each month, proof for each output"
    )

    await userEvent.click(screen.getByRole("checkbox", { name: /^Name/ }))
    await userEvent.click(screen.getByRole("checkbox", { name: /^Position/ }))
    await userEvent.click(screen.getByRole("checkbox", { name: /^At least 3/ }))
    await userEvent.click(screen.getByRole("checkbox", { name: /^Proof/ }))
    expect(note().value).toBe("Missing: signature")

    await userEvent.type(note(), " on page 2")
    await userEvent.click(screen.getByRole("checkbox", { name: /^Proof/ }))
    expect(note().value).toBe(
      "Missing: signature, proof for each output on page 2"
    )
  })

  it("leaves a note the reviewer replaced alone", async () => {
    setup()
    await open()
    await userEvent.clear(note())
    await userEvent.type(note(), "Please redo the cover.")
    await userEvent.click(screen.getByRole("checkbox", { name: /^Name/ }))
    expect(note().value).toBe("Please redo the cover.")
  })

  it("enables Accept only when all five are ticked", async () => {
    setup()
    await open()
    for (const box of screen.getAllByRole("checkbox"))
      await userEvent.click(box)
    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Accept anyway" })).toBeNull()
    expect(note().value).toBe("")
  })

  it("accepts with the version it opened with, toasts and closes", async () => {
    acceptReportAction.mockResolvedValue({ ok: true })
    setup()
    await open()

    await userEvent.click(screen.getByRole("button", { name: "Accept anyway" }))

    await waitFor(() =>
      expect(acceptReportAction).toHaveBeenCalledWith({
        reportId: ID,
        fileVersion: 1,
      })
    )
    expect(toastSuccess).toHaveBeenCalledWith("Report accepted.")
    await waitFor(() =>
      expect(window.location.search).toBe("?status=submitted")
    )
  })

  it("sends back with the note, toasts and closes", async () => {
    sendBackReportAction.mockResolvedValue({ ok: true })
    setup()
    await open()
    await userEvent.click(screen.getByRole("checkbox", { name: /^Name/ }))

    await userEvent.click(screen.getByRole("button", { name: "Send back" }))

    await waitFor(() => expect(sendBackReportAction).toHaveBeenCalledTimes(1))
    expect(sendBackReportAction).toHaveBeenCalledWith({
      reportId: ID,
      fileVersion: 1,
      note: "Missing: position, signature, at least 3 tasks each month, proof for each output",
    })
    expect(toastSuccess).toHaveBeenCalledWith("Report sent back.")
  })

  it("asks for a note and calls nothing when it is blank", async () => {
    setup()
    await open()
    await userEvent.clear(note())

    await userEvent.click(screen.getByRole("button", { name: "Send back" }))

    expect(
      screen.getByText("Add a note so they know what to fix.")
    ).toBeInTheDocument()
    expect(note()).toHaveFocus()
    expect(sendBackReportAction).not.toHaveBeenCalled()
  })

  it("offers Send back alone for an accepted report", async () => {
    setup([row({ status: "accepted", canAccept: false })])
    const panel = await open()
    expect(
      within(panel).getByRole("button", { name: "Send back" })
    ).toBeInTheDocument()
    expect(within(panel).queryByRole("button", { name: /^Accept/ })).toBeNull()
  })

  it("stays open with the ticks and note on a stale file, with the drawer's own copy", async () => {
    acceptReportAction.mockResolvedValue({ ok: false, code: "reports.stale" })
    setup()
    await open()
    await userEvent.click(screen.getByRole("checkbox", { name: /^Name/ }))
    await userEvent.type(note(), " extra")

    await userEvent.click(screen.getByRole("button", { name: "Accept anyway" }))

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "This report was replaced while you were reviewing — reload to see the new file."
      )
    )
    expect(refresh).toHaveBeenCalled()
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(screen.getByRole("checkbox", { name: /^Name/ })).toBeChecked()
    expect(note().value).toMatch(/ extra$/)
  })

  it("says something changed when the status moved", async () => {
    acceptReportAction.mockResolvedValue({
      ok: false,
      code: "reports.not_reviewable",
    })
    setup()
    await open()
    await userEvent.click(screen.getByRole("button", { name: "Accept anyway" }))
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Something changed since you opened this. Review the latest and try again."
      )
    )
  })

  it("keeps the file version it opened with across a background refresh", async () => {
    acceptReportAction.mockResolvedValue({ ok: true })
    const { again } = setup()
    await open()

    again([row({ fileVersion: 2 })])
    await userEvent.click(screen.getByRole("button", { name: "Accept anyway" }))

    await waitFor(() =>
      expect(acceptReportAction).toHaveBeenCalledWith({
        reportId: ID,
        fileVersion: 1,
      })
    )
  })

  it("keeps the buttons but makes them inert once a refresh says the database no longer offers them", async () => {
    const { again } = setup()
    await open()
    await userEvent.click(screen.getByRole("checkbox", { name: /^Name/ }))

    again([row({ canAccept: false, canSendBack: false })])

    const accept = screen.getByRole("button", { name: "Accept anyway" })
    const sendBack = screen.getByRole("button", { name: "Send back" })
    expect(accept).toHaveAttribute("aria-disabled", "true")
    expect(sendBack).toHaveAttribute("aria-disabled", "true")
    await userEvent.click(accept)
    await userEvent.click(sendBack)
    expect(acceptReportAction).not.toHaveBeenCalled()
    expect(sendBackReportAction).not.toHaveBeenCalled()
    expect(screen.getByRole("checkbox", { name: /^Name/ })).toBeChecked()

    again([])
    expect(
      screen.getByRole("button", { name: "Accept anyway" })
    ).toHaveAttribute("aria-disabled", "true")
  })

  it("shows the spinner only in the button that is running", async () => {
    acceptReportAction.mockReturnValue(new Promise(() => {}))
    setup()
    await open()
    await userEvent.click(screen.getByRole("button", { name: "Accept anyway" }))
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Accept anyway" })
          .querySelector("svg")
      ).not.toBeNull()
    )
    expect(
      screen.getByRole("button", { name: "Send back" }).querySelector("svg")
    ).toBeNull()
  })

  it("does not close another report's drawer when a save finishes after Back", async () => {
    const OTHER = "00000000-0000-4000-8000-000000000002"
    let finish: (v: { ok: true }) => void = () => {}
    acceptReportAction.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve
      })
    )
    const other = row({ key: OTHER, reportId: OTHER, name: "Ben Lim" })
    setup([row(), other])
    await open()
    await userEvent.click(screen.getByRole("button", { name: "Accept anyway" }))

    act(() => window.history.back())
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    await userEvent.click(
      screen.getByRole("button", { name: "Review Ben Lim's report" })
    )
    await dialog()
    await act(async () => finish({ ok: true }))

    expect(toastSuccess).toHaveBeenCalledWith("Report accepted.")
    expect(window.location.search).toContain(`review=${OTHER}`)
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  it("opens from a reload on the current row, and not for an unknown or unreviewable id", async () => {
    window.history.replaceState(null, "", `/admin/reports?review=${ID}`)
    const first = setup()
    expect(await dialog()).toBeInTheDocument()
    first.unmount()
    cleanup()

    window.history.replaceState(null, "", "/admin/reports?review=nope")
    setup()
    expect(screen.queryByRole("dialog")).toBeNull()
    cleanup()

    window.history.replaceState(null, "", `/admin/reports?review=${ID}`)
    setup([
      row({ status: "needs_revision", canAccept: false, canSendBack: false }),
    ])
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("closes on Back with the filters unchanged, and returns focus to the row's Review", async () => {
    setup()
    const trigger = screen.getByRole("button", {
      name: "Review Ana Cruz's report",
    })
    await open()

    act(() => window.history.back())

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(window.location.search).toBe("?status=submitted")
    await waitFor(() => expect(trigger).toHaveFocus())
  })

  it("moves focus into the drawer on open", async () => {
    setup()
    const panel = await open()
    await waitFor(() =>
      expect(panel).toContainElement(document.activeElement as HTMLElement)
    )
  })

  it("falls back to the page's heading when the row's Review is gone", async () => {
    const { again } = setup()
    await open()
    again([row({ canAccept: false, canSendBack: false })])
    act(() => window.history.back())
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Reports" })).toHaveFocus()
    )
  })

  it("moves focus to the heading when the row leaves after the drawer closed", async () => {
    sendBackReportAction.mockResolvedValue({ ok: true })
    const { again } = setup()
    await open()
    await userEvent.click(screen.getByRole("button", { name: "Send back" }))
    const trigger = await screen.findByRole("button", {
      name: "Review Ana Cruz's report",
    })
    await waitFor(() => expect(trigger).toHaveFocus())

    again([])
    expect(screen.getByRole("heading", { name: "Reports" })).toHaveFocus()
  })

  it("has no axe violations", async () => {
    setup()
    const panel = await open()
    const results = await axe.run(panel, {
      rules: { "color-contrast": { enabled: false } },
    })
    expect(results.violations).toEqual([])
  })
})
