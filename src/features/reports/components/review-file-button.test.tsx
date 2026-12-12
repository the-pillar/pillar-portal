// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { openReportFileAction } = vi.hoisted(() => ({
  openReportFileAction: vi.fn(),
}))

vi.mock("../actions", () => ({ openReportFileAction }))

import { BLOCKED_TAB, ReviewFileButton } from "./review-file-button"

const assign = vi.fn()
let tab: {
  opener: unknown
  close: ReturnType<typeof vi.fn>
  location: { href: string }
}

beforeEach(() => {
  tab = { opener: "page", close: vi.fn(), location: { href: "" } }
  vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window)
  Object.defineProperty(window, "location", {
    value: { assign },
    configurable: true,
  })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe("ReviewFileButton", () => {
  it("opens the tab inside the click, then points it at the URL with its opener cleared", async () => {
    openReportFileAction.mockResolvedValue({
      ok: true,
      url: "https://signed/1",
    })
    render(<ReviewFileButton reportId="r" download={false} fileName="a.pdf" />)

    await userEvent.click(
      screen.getByRole("button", { name: "Open file: a.pdf" })
    )

    await waitFor(() => expect(tab.location.href).toBe("https://signed/1"))
    expect(window.open).toHaveBeenCalledWith("", "_blank")
    expect(openReportFileAction).toHaveBeenCalledWith("r", false)
    expect(tab.opener).toBeNull()
    expect(assign).not.toHaveBeenCalled()
  })

  it("closes the blank tab and says so when the file can't be opened", async () => {
    openReportFileAction.mockResolvedValue({
      ok: false,
      code: "reports.open_failed",
    })
    render(<ReviewFileButton reportId="r" download={false} fileName="a.pdf" />)

    await userEvent.click(screen.getByRole("button", { name: /Open file/ }))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't open the file — try again."
    )
    expect(tab.close).toHaveBeenCalled()
  })

  it("says the browser blocked the tab, and asks for nothing", async () => {
    vi.spyOn(window, "open").mockReturnValue(null)
    render(<ReviewFileButton reportId="r" download={false} fileName="a.pdf" />)

    await userEvent.click(screen.getByRole("button", { name: /Open file/ }))

    expect(await screen.findByRole("alert")).toHaveTextContent(BLOCKED_TAB)
    expect(openReportFileAction).not.toHaveBeenCalled()
  })

  it("downloads a Word file without a new tab", async () => {
    openReportFileAction.mockResolvedValue({
      ok: true,
      url: "https://signed/2",
    })
    render(<ReviewFileButton reportId="r" download fileName="a.docx" />)

    await userEvent.click(
      screen.getByRole("button", { name: "Download: a.docx" })
    )

    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://signed/2"))
    expect(openReportFileAction).toHaveBeenCalledWith("r", true)
    expect(window.open).not.toHaveBeenCalled()
  })
})
