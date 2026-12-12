// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it } from "vitest"

import { SemesterSettings } from "./semester-settings"

afterEach(cleanup)

describe("SemesterSettings", () => {
  it("is collapsed by default, with its forms still mounted", () => {
    render(
      <SemesterSettings defaultOpen={false}>
        <input aria-label="inside" />
      </SemesterSettings>
    )

    const button = screen.getByRole("button", { name: "Semester settings" })
    expect(button).toHaveAttribute("aria-expanded", "false")
    expect(screen.getByLabelText("inside")).not.toBeVisible()
  })

  it("opens and closes on the button", async () => {
    render(
      <SemesterSettings defaultOpen={false}>
        <input aria-label="inside" />
      </SemesterSettings>
    )
    const button = screen.getByRole("button", { name: "Semester settings" })

    await userEvent.click(button)
    expect(button).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByLabelText("inside")).toBeVisible()

    await userEvent.click(button)
    expect(button).toHaveAttribute("aria-expanded", "false")
  })

  it("starts open when no window is set", () => {
    render(
      <SemesterSettings defaultOpen>
        <input aria-label="inside" />
      </SemesterSettings>
    )

    expect(
      screen.getByRole("button", { name: "Semester settings" })
    ).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByLabelText("inside")).toBeVisible()
  })
})
