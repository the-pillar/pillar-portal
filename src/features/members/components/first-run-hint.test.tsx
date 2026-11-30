// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { cleanup, render, screen } from "@testing-library/react"
import axe from "axe-core"
import { afterEach, describe, expect, it, vi } from "vitest"

import { FirstRunHint } from "./first-run-hint"

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("FirstRunHint", () => {
  it("says what to do, in one line of text with no card", async () => {
    const { container } = render(
      <main>
        <FirstRunHint shown record={vi.fn()} />
      </main>
    )

    expect(container.querySelector("p")?.textContent).toBe(
      "New here? Tap I'm on it to take this task. When it's ready, add your link and tap Send for review."
    )
    expect(screen.queryByRole("region")).toBeNull()
    expect(
      (
        await axe.run(container, {
          rules: { "color-contrast": { enabled: false } },
        })
      ).violations
    ).toEqual([])
  })

  it("records first_run_shown once when it renders unshown", () => {
    const record = vi.fn().mockResolvedValue({ ok: true })
    const { rerender } = render(<FirstRunHint shown={false} record={record} />)

    rerender(<FirstRunHint shown={false} record={record} />)

    expect(record).toHaveBeenCalledExactlyOnceWith("first_run_shown")
  })

  it("records nothing when it has been shown before", () => {
    const record = vi.fn()
    render(<FirstRunHint shown record={record} />)

    expect(record).not.toHaveBeenCalled()
  })

  it("ignores a failed write", async () => {
    const record = vi.fn().mockRejectedValue(new Error("offline"))
    render(<FirstRunHint shown={false} record={record} />)

    await Promise.resolve()

    expect(screen.getByText(/New here\?/, { exact: false })).toBeInTheDocument()
  })
})
