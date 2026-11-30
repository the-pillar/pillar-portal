// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import axe from "axe-core"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AccountStateNotice } from "./account-state-notice"

const { signOutAction } = vi.hoisted(() => ({ signOutAction: vi.fn() }))

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }))

vi.mock("../actions", () => ({ signOutAction }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))

const NEXT = "/dashboard/tasks/abc?view=board"

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-11-30T00:00:00Z"))
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe("AccountStateNotice", () => {
  it.each([
    [
      "pending",
      "Awaiting approval",
      "You're signed in — a Board member will approve you shortly. Tell your editor or head you've joined. Once you're approved, this page opens your tasks by itself — or tap your task link again.",
    ],
    [
      "declined",
      "Access declined",
      "Your access request wasn't approved. If this is a mistake, ask your editor or head.",
    ],
    [
      "deactivated",
      "No access",
      "Your access to the portal has ended. If this is a mistake, ask your editor or head.",
    ],
  ] as const)(
    "shows a %s member their state, and Sign out signs them out keeping next",
    async (state, title, text) => {
      const user = userEvent.setup()
      const { container } = render(
        <main>
          <AccountStateNotice state={state} next={NEXT} />
        </main>
      )

      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(title)
      expect(screen.getByText(text)).toBeInTheDocument()
      const signOut = screen.getByRole("button", { name: "Sign out" })
      const field = signOut.closest("form")?.querySelector('input[name="next"]')
      expect(field).toHaveAttribute("type", "hidden")
      expect(field).toHaveValue(NEXT)
      expect(
        (
          await axe.run(container, {
            rules: { "color-contrast": { enabled: false } },
          })
        ).violations
      ).toEqual([])

      await user.click(signOut)

      await waitFor(() => expect(signOutAction).toHaveBeenCalledOnce())
      const formData = signOutAction.mock.calls[0][0] as FormData
      expect(formData.get("next")).toBe(NEXT)
    }
  )
  describe("the re-check on Awaiting approval", () => {
    function setVisibility(state: "visible" | "hidden") {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => state,
      })
    }

    afterEach(() => setVisibility("visible"))

    it("refreshes when the tab becomes visible and when the window regains focus", () => {
      render(<AccountStateNotice state="pending" next={NEXT} />)

      document.dispatchEvent(new Event("visibilitychange"))
      expect(refresh).toHaveBeenCalledTimes(1)

      vi.setSystemTime(new Date("2026-11-30T00:00:05Z"))
      window.dispatchEvent(new Event("focus"))
      expect(refresh).toHaveBeenCalledTimes(2)
    })

    it("refreshes at most once a second", () => {
      render(<AccountStateNotice state="pending" next={NEXT} />)

      document.dispatchEvent(new Event("visibilitychange"))
      window.dispatchEvent(new Event("focus"))
      expect(refresh).toHaveBeenCalledTimes(1)

      vi.setSystemTime(new Date("2026-11-30T00:00:01Z"))
      window.dispatchEvent(new Event("focus"))
      expect(refresh).toHaveBeenCalledTimes(2)
    })

    it("does nothing while the page is hidden", () => {
      render(<AccountStateNotice state="pending" next={NEXT} />)
      setVisibility("hidden")

      document.dispatchEvent(new Event("visibilitychange"))
      window.dispatchEvent(new Event("focus"))

      expect(refresh).not.toHaveBeenCalled()
    })

    it("stops listening when the notice goes away", () => {
      const { unmount } = render(
        <AccountStateNotice state="pending" next={NEXT} />
      )
      unmount()

      window.dispatchEvent(new Event("focus"))

      expect(refresh).not.toHaveBeenCalled()
    })

    it.each(["declined", "deactivated"] as const)(
      "isn't there for %s",
      (state) => {
        render(<AccountStateNotice state={state} next={NEXT} />)

        window.dispatchEvent(new Event("focus"))

        expect(refresh).not.toHaveBeenCalled()
      }
    )
  })
})
