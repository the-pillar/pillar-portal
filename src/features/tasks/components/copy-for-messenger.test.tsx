// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import axe from "axe-core"
import { afterEach, describe, expect, it, vi } from "vitest"

const { success } = vi.hoisted(() => ({ success: vi.fn() }))
vi.mock("@/components/ui/toast", () => ({ toast: { success } }))

import { CopyForMessenger } from "./copy-for-messenger"

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

const MESSAGE = "📌 T — Writer · due Fri, Oct 16, 5:00 PM\nhttps://x.test/y"

describe("CopyForMessenger", () => {
  it("copies and toasts, with no text box", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const user = userEvent.setup({ writeToClipboard: false })
    vi.stubGlobal("navigator", { clipboard: { writeText } })
    render(<CopyForMessenger message={MESSAGE} />)
    await user.click(screen.getByRole("button", { name: "Copy for Messenger" }))
    expect(writeText).toHaveBeenCalledWith(MESSAGE)
    expect(success).toHaveBeenCalledWith("Copied — paste it in Messenger.")
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
  })

  it("shrugs off a rejecting onCopied: the toast still shows (vitest fails the run on an unhandled rejection)", async () => {
    const user = userEvent.setup({ writeToClipboard: false })
    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    })
    render(
      <CopyForMessenger
        message={MESSAGE}
        onCopied={() => Promise.reject(new Error("network"))}
      />
    )
    await user.click(screen.getByRole("button", { name: "Copy for Messenger" }))
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(success).toHaveBeenCalledWith("Copied — paste it in Messenger.")
  })

  it("calls onCopied after a copy that worked, and not after one that did not", async () => {
    const onCopied = vi.fn()
    const user = userEvent.setup({ writeToClipboard: false })
    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    })
    render(<CopyForMessenger message={MESSAGE} onCopied={onCopied} />)
    await user.click(screen.getByRole("button", { name: "Copy for Messenger" }))
    expect(onCopied).toHaveBeenCalledOnce()

    cleanup()
    onCopied.mockClear()
    vi.stubGlobal("navigator", {})
    render(<CopyForMessenger message={MESSAGE} onCopied={onCopied} />)
    await user.click(screen.getByRole("button", { name: "Copy for Messenger" }))
    expect(onCopied).not.toHaveBeenCalled()
  })

  it.each([
    ["no clipboard", {}],
    [
      "a refused write",
      { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("no")) } },
    ],
  ])("shows a selected text box on %s", async (_name, nav) => {
    const user = userEvent.setup({ writeToClipboard: false })
    vi.stubGlobal("navigator", nav)
    render(<CopyForMessenger message={MESSAGE} />)
    await user.click(screen.getByRole("button", { name: "Copy for Messenger" }))
    const box = screen.getByRole("textbox", { name: "Message to copy" })
    expect(box).toHaveValue(MESSAGE)
    expect(box).toHaveFocus()
    expect((box as HTMLTextAreaElement).selectionEnd).toBe(MESSAGE.length)
    expect(
      screen.getByText("Copy this and paste it in Messenger.")
    ).toBeInTheDocument()
    expect(success).not.toHaveBeenCalled()
    const { violations } = await axe.run(document.body, {
      rules: {
        "color-contrast": { enabled: false },
        region: { enabled: false },
      },
    })
    expect(violations).toEqual([])
  })

  it("offers no Share where the browser has none", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn() } })
    render(<CopyForMessenger message={MESSAGE} />)
    await act(async () => {})
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull()
  })

  describe("Share", () => {
    const axeOptions = {
      rules: {
        "color-contrast": { enabled: false },
        region: { enabled: false },
      },
    }

    it("sits beside Copy for Messenger and passes axe", async () => {
      vi.stubGlobal("navigator", { share: vi.fn() })
      render(<CopyForMessenger message={MESSAGE} />)
      const share = await screen.findByRole("button", { name: "Share" })
      const copy = screen.getByRole("button", { name: "Copy for Messenger" })
      expect(share).toHaveClass("min-h-11")
      expect(copy).toHaveClass("min-h-11")
      expect(copy.parentElement).toBe(share.parentElement)
      const { violations } = await axe.run(document.body, axeOptions)
      expect(violations).toEqual([])
    })

    it("shares the full message synchronously in the tap, then calls onCopied", async () => {
      const share = vi.fn().mockResolvedValue(undefined)
      const onCopied = vi.fn()
      vi.stubGlobal("navigator", { share })
      render(<CopyForMessenger message={MESSAGE} onCopied={onCopied} />)
      const button = await screen.findByRole("button", { name: "Share" })
      fireEvent.click(button)
      // Called before any await, within the click itself.
      expect(share).toHaveBeenCalledExactlyOnceWith({ text: MESSAGE })
      expect(onCopied).not.toHaveBeenCalled()
      await waitFor(() => expect(onCopied).toHaveBeenCalledOnce())
      expect(screen.queryByRole("textbox")).toBeNull()
    })

    it("says nothing when the share is cancelled", async () => {
      const onCopied = vi.fn()
      vi.stubGlobal("navigator", {
        share: vi.fn().mockRejectedValue(new DOMException("x", "AbortError")),
      })
      render(<CopyForMessenger message={MESSAGE} onCopied={onCopied} />)
      fireEvent.click(await screen.findByRole("button", { name: "Share" }))
      await new Promise((resolve) => setTimeout(resolve, 10))
      expect(screen.queryByRole("textbox")).toBeNull()
      expect(onCopied).not.toHaveBeenCalled()
      expect(success).not.toHaveBeenCalled()
    })

    it("opens the text box on any other failure", async () => {
      vi.stubGlobal("navigator", {
        share: vi
          .fn()
          .mockRejectedValue(new DOMException("x", "NotAllowedError")),
      })
      render(<CopyForMessenger message={MESSAGE} />)
      fireEvent.click(await screen.findByRole("button", { name: "Share" }))
      expect(
        await screen.findByRole("textbox", { name: "Message to copy" })
      ).toHaveValue(MESSAGE)
    })
  })

  it("reads Copied with a check for 2 seconds after a copy that worked", async () => {
    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    })
    render(<CopyForMessenger message={MESSAGE} />)
    await act(async () => {})
    vi.useFakeTimers()
    try {
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Copy for Messenger" })
        )
      })
      expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument()
      act(() => {
        vi.advanceTimersByTime(1999)
      })
      expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument()
      act(() => {
        vi.advanceTimersByTime(1)
      })
      expect(
        screen.getByRole("button", { name: "Copy for Messenger" })
      ).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it("names Copy and Share for a label, and gives each instance its own text box (Story 8.22)", async () => {
    const user = userEvent.setup({ writeToClipboard: false })
    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error("no")) },
    })
    render(
      <>
        <CopyForMessenger message="one" label="First" />
        <CopyForMessenger message="two" label="Second" />
      </>
    )

    await user.click(
      screen.getByRole("button", { name: "Copy for Messenger: First" })
    )
    await user.click(
      screen.getByRole("button", { name: "Copy for Messenger: Second" })
    )

    const boxes = screen.getAllByRole("textbox")
    expect(boxes).toHaveLength(2)
    expect(boxes[0].id).not.toBe(boxes[1].id)
    expect(boxes[0]).toHaveAccessibleName("Message to copy")
  })
})
