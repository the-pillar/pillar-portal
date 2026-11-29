// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { cleanup, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { HiddenTabCount } from "./hidden-tab-count"

let hidden = false

beforeEach(() => {
  hidden = false
  document.title = "Admin home · The Pillar"
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  })
})

afterEach(cleanup)

function setHidden(value: boolean) {
  hidden = value
  document.dispatchEvent(new Event("visibilitychange"))
}

describe("HiddenTabCount", () => {
  it("renders nothing and leaves a visible tab's title plain", () => {
    const { container } = render(<HiddenTabCount count={2} />)

    expect(container).toBeEmptyDOMElement()
    expect(document.title).toBe("Admin home · The Pillar")
  })

  it("leads a hidden tab's title with the count, and plain again once shown", () => {
    render(<HiddenTabCount count={2} />)

    setHidden(true)
    expect(document.title).toBe("(2) Admin home · The Pillar")

    setHidden(false)
    expect(document.title).toBe("Admin home · The Pillar")
  })

  it("follows the count while hidden, and drops it at 0", () => {
    const { rerender } = render(<HiddenTabCount count={2} />)
    setHidden(true)

    rerender(<HiddenTabCount count={3} />)
    expect(document.title).toBe("(3) Admin home · The Pillar")

    rerender(<HiddenTabCount count={0} />)
    expect(document.title).toBe("Admin home · The Pillar")
  })

  it("starts with the prefix when mounted in a hidden tab", () => {
    hidden = true
    render(<HiddenTabCount count={1} />)

    expect(document.title).toBe("(1) Admin home · The Pillar")
  })

  it("takes only its own prefix off on unmount", () => {
    const { unmount } = render(<HiddenTabCount count={2} />)
    setHidden(true)

    unmount()

    expect(document.title).toBe("Admin home · The Pillar")
  })
})
