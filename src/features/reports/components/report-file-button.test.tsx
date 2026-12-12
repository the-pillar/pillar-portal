// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { openReportFileAction } = vi.hoisted(() => ({
  openReportFileAction: vi.fn(),
}))

vi.mock("../actions", () => ({ openReportFileAction }))

import { ReportFileButton } from "./report-file-button"

const assign = vi.fn()

beforeEach(() => {
  vi.spyOn(window, "open")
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

describe("ReportFileButton", () => {
  it("opens a PDF in this tab, minting a URL per tap", async () => {
    openReportFileAction
      .mockResolvedValueOnce({ ok: true, url: "https://signed/1" })
      .mockResolvedValueOnce({ ok: true, url: "https://signed/2" })
    render(<ReportFileButton reportId="r" download={false} fileName="a.pdf" />)

    await userEvent.click(screen.getByRole("button", { name: /Open file/ }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://signed/1"))
    await userEvent.click(screen.getByRole("button", { name: /Open file/ }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://signed/2"))
    expect(openReportFileAction).toHaveBeenCalledTimes(2)
    expect(window.open).not.toHaveBeenCalled()
    expect(document.body.innerHTML).not.toContain("https://signed")
  })

  it("downloads a Word file in place, with no new tab", async () => {
    openReportFileAction.mockResolvedValue({
      ok: true,
      url: "https://signed/3",
    })
    render(<ReportFileButton reportId="r" download fileName="a.docx" />)

    await userEvent.click(screen.getByRole("button", { name: /Download/ }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://signed/3"))
    expect(window.open).not.toHaveBeenCalled()
  })

  it("asks for an attachment on Download, never on Open file", async () => {
    openReportFileAction.mockResolvedValue({
      ok: true,
      url: "https://signed/4",
    })
    render(<ReportFileButton reportId="r" download fileName="a.pdf" />)
    await userEvent.click(screen.getByRole("button", { name: /Download/ }))
    await waitFor(() =>
      expect(openReportFileAction).toHaveBeenCalledWith("r", true)
    )
    cleanup()

    render(<ReportFileButton reportId="r" download={false} fileName="a.pdf" />)
    await userEvent.click(screen.getByRole("button", { name: /Open file/ }))
    await waitFor(() =>
      expect(openReportFileAction).toHaveBeenLastCalledWith("r", false)
    )
  })

  it("says it couldn't open the file and stays on the page", async () => {
    openReportFileAction.mockResolvedValue({
      ok: false,
      code: "reports.open_failed",
    })
    render(<ReportFileButton reportId="r" download={false} fileName="a.pdf" />)

    await userEvent.click(screen.getByRole("button", { name: /Open file/ }))
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't open the file — try again."
    )
    expect(assign).not.toHaveBeenCalled()
  })
})
