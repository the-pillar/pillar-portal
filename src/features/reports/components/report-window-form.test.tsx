// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ReportWindowForm } from "./report-window-form"

const { setReportWindowAction, refresh, toastError, toastSuccess } = vi.hoisted(
  () => ({
    setReportWindowAction: vi.fn(),
    refresh: vi.fn(),
    toastError: vi.fn(),
    toastSuccess: vi.fn(),
  })
)

vi.mock("../actions", () => ({ setReportWindowAction }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))
vi.mock("@/components/ui/toast", () => ({
  toast: { error: toastError, success: toastSuccess },
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("ReportWindowForm", () => {
  it("opens on the stored times as Philippine wall-clock", () => {
    render(
      <ReportWindowForm
        opensAt="2026-12-01T00:00:00Z"
        closesAt="2026-12-15T09:30:00Z"
      />
    )

    expect(screen.getByLabelText("Opens (PHT)")).toHaveValue("2026-12-01T08:00")
    expect(screen.getByLabelText("Closes (PHT)")).toHaveValue(
      "2026-12-15T17:30"
    )
  })

  it("saves what was entered and toasts", async () => {
    setReportWindowAction.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    render(<ReportWindowForm opensAt={null} closesAt={null} />)

    fireEvent.change(screen.getByLabelText("Opens (PHT)"), {
      target: { value: "2026-12-01T08:00" },
    })
    fireEvent.change(screen.getByLabelText("Closes (PHT)"), {
      target: { value: "2026-12-15T17:00" },
    })
    await user.click(screen.getByRole("button", { name: "Save window" }))

    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Collection window saved.")
    )
    expect(setReportWindowAction).toHaveBeenCalledWith({
      opensAt: "2026-12-01T08:00",
      closesAt: "2026-12-15T17:00",
    })
  })

  it("toasts a refusal's copy", async () => {
    setReportWindowAction.mockResolvedValue({
      ok: false,
      code: "reports.window_order",
    })
    const user = userEvent.setup()
    render(
      <ReportWindowForm
        opensAt="2026-12-01T00:00:00Z"
        closesAt="2026-12-15T09:30:00Z"
      />
    )

    await user.click(screen.getByRole("button", { name: "Save window" }))

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "The window has to close after it opens."
      )
    )
  })
})
