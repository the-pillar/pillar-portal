// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { StartSemesterForm } from "./start-semester-form"

const { createTermAction, refresh, toastError, toastSuccess } = vi.hoisted(
  () => ({
    createTermAction: vi.fn(),
    refresh: vi.fn(),
    toastError: vi.fn(),
    toastSuccess: vi.fn(),
  })
)

vi.mock("../actions", () => ({ createTermAction }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))
vi.mock("@/components/ui/toast", () => ({
  toast: { error: toastError, success: toastSuccess },
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("StartSemesterForm", () => {
  it("prefills the semester after the current one", () => {
    render(
      <StartSemesterForm
        current={{ academicYear: "2026-2027", semester: "2nd_sem" }}
      />
    )

    expect(screen.getByLabelText("School year")).toHaveValue("2027-2028")
    expect(screen.getByLabelText("Semester")).toHaveValue("1st_sem")
  })

  it("confirms, starts the semester and toasts", async () => {
    createTermAction.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    render(<StartSemesterForm current={null} />)

    await user.type(screen.getByLabelText("School year"), "2026-2027")
    await user.click(screen.getByRole("button", { name: "Start new semester" }))

    expect(
      await screen.findByText("Start 1st semester 2026-2027?")
    ).toBeVisible()
    expect(
      screen.getByText(
        "It becomes the current semester. Uploads stay closed until you set its collection window."
      )
    ).toBeVisible()
    expect(createTermAction).not.toHaveBeenCalled()

    const buttons = screen.getAllByRole("button", { name: "Start semester" })
    await user.click(buttons[buttons.length - 1])

    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith(
        "1st semester 2026-2027 started."
      )
    )
    expect(createTermAction).toHaveBeenCalledWith({
      academicYear: "2026-2027",
      semester: "1st_sem",
    })
  })

  it("toasts a refusal's copy and re-reads", async () => {
    createTermAction.mockResolvedValue({
      ok: false,
      code: "reports.term_exists",
    })
    const user = userEvent.setup()
    render(<StartSemesterForm current={null} />)

    await user.type(screen.getByLabelText("School year"), "2026-2027")
    await user.click(screen.getByRole("button", { name: "Start new semester" }))
    const buttons = await screen.findAllByRole("button", {
      name: "Start semester",
    })
    await user.click(buttons[buttons.length - 1])

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("That semester already exists.")
    )
    expect(refresh).toHaveBeenCalled()
  })
})
