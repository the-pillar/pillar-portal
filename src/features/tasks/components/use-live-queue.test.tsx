// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useLiveQueue } from "./use-live-queue"

type Row = { id: string; title: string }

function Queue({ rows }: { rows: Row[] }) {
  const queue = useLiveQueue({
    items: rows,
    getId: (row) => row.id,
    getTitle: (row) => row.title,
    rowId: (row) => `row-${row.id}`,
    headingId: "heading",
  })
  return (
    <section>
      <h2 id="heading" tabIndex={-1}>
        Queue
      </h2>
      <p role="status">{queue.status}</p>
      <ul>
        {queue.items.map((row) => (
          <li key={row.id} id={`row-${row.id}`} tabIndex={-1}>
            {row.title}
            <button type="button">{`Act on ${row.title}`}</button>
          </li>
        ))}
      </ul>
    </section>
  )
}

const A = { id: "a", title: "Alpha" }
const B = { id: "b", title: "Bravo" }
const C = { id: "c", title: "Charlie" }
const D = { id: "d", title: "Delta" }

let hidden = false
beforeEach(() => {
  hidden = false
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  })
})
afterEach(cleanup)

const titles = () =>
  screen.getAllByRole("listitem").map((li) => li.firstChild?.textContent)

describe("useLiveQueue", () => {
  it("keeps rows in the order they first rendered, and adds new ones at the end", () => {
    const { rerender } = render(<Queue rows={[A, B]} />)

    // The server now sorts D first and B before A.
    rerender(<Queue rows={[D, B, A]} />)

    expect(titles()).toEqual(["Alpha", "Bravo", "Delta"])
  })

  it("drops a row that left and keeps the rest in place", () => {
    const { rerender } = render(<Queue rows={[A, B, C]} />)

    rerender(<Queue rows={[C, A]} />)

    expect(titles()).toEqual(["Alpha", "Charlie"])
  })

  it("moves focus to the next row when someone else's change removes the focused one, and says so", () => {
    const { rerender } = render(<Queue rows={[A, B, C]} />)
    screen.getByRole("button", { name: "Act on Bravo" }).focus()

    rerender(<Queue rows={[A, C]} />)

    expect(document.activeElement).toBe(document.getElementById("row-c"))
    expect(screen.getByRole("status")).toHaveTextContent(
      "Bravo left the queue."
    )
  })

  it("falls back to the previous row for the last one, then to the heading", () => {
    const { rerender } = render(<Queue rows={[A, B]} />)
    screen.getByRole("button", { name: "Act on Bravo" }).focus()
    rerender(<Queue rows={[A]} />)
    expect(document.activeElement).toBe(document.getElementById("row-a"))

    screen.getByRole("button", { name: "Act on Alpha" }).focus()
    rerender(<Queue rows={[]} />)
    expect(document.activeElement).toBe(document.getElementById("heading"))
  })

  it("holds the message while the tab is hidden, and says it once shown", () => {
    const { rerender } = render(<Queue rows={[A, B]} />)
    screen.getByRole("button", { name: "Act on Alpha" }).focus()
    hidden = true

    rerender(<Queue rows={[B]} />)
    expect(screen.getByRole("status")).toBeEmptyDOMElement()

    act(() => {
      hidden = false
      document.dispatchEvent(new Event("visibilitychange"))
    })
    expect(screen.getByRole("status")).toHaveTextContent(
      "Alpha left the queue."
    )
  })

  it("stays out of it when focus isn't on the removed row, or the row's own action moved it", () => {
    const { rerender } = render(<Queue rows={[A, B, C]} />)
    screen.getByRole("button", { name: "Act on Alpha" }).focus()

    // Someone else's row goes: focus stays, nothing is said.
    rerender(<Queue rows={[A, C]} />)
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Act on Alpha" })
    )
    expect(screen.getByRole("status")).toBeEmptyDOMElement()

    // A button clicked in the row is its own action, which moves focus
    // itself and says its piece.
    const act1 = screen.getByRole("button", { name: "Act on Alpha" })
    act1.focus()
    fireEvent.click(act1)
    document.getElementById("heading")?.focus()
    rerender(<Queue rows={[C]} />)
    expect(document.activeElement).toBe(document.getElementById("heading"))
    expect(screen.getByRole("status")).toBeEmptyDOMElement()
  })

  it("treats a removal as the row's own action only within 10 s of a click in it", () => {
    vi.useFakeTimers()
    try {
      const { rerender } = render(<Queue rows={[A, B]} />)
      const button = screen.getByRole("button", { name: "Act on Alpha" })
      button.focus()
      fireEvent.click(button)

      vi.advanceTimersByTime(11_000)
      // Focus fell to the page, as when someone else's change took the row.
      ;(document.activeElement as HTMLElement).blur()
      rerender(<Queue rows={[B]} />)

      expect(document.activeElement).toBe(document.getElementById("row-b"))
      expect(screen.getByRole("status")).toHaveTextContent(
        "Alpha left the queue."
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it("doesn't push a shown row out or announce when the server sorts a new row first into a limited view", () => {
    function Limited({ rows }: { rows: Row[] }) {
      const queue = useLiveQueue({
        items: rows,
        getId: (row) => row.id,
        getTitle: (row) => row.title,
        rowId: (row) => `row-${row.id}`,
        headingId: "heading",
      })
      return (
        <div>
          <h2 id="heading" tabIndex={-1}>
            Q
          </h2>
          <p role="status">{queue.status}</p>
          <ul>
            {queue.items.slice(0, 2).map((row) => (
              <li key={row.id} id={`row-${row.id}`} tabIndex={-1}>
                {row.title}
              </li>
            ))}
          </ul>
        </div>
      )
    }
    const { rerender } = render(<Limited rows={[A, B]} />)
    document.getElementById("row-b")?.focus()

    rerender(<Limited rows={[D, A, B]} />)

    expect(titles()).toEqual(["Alpha", "Bravo"])
    expect(document.activeElement).toBe(document.getElementById("row-b"))
    expect(screen.getByRole("status")).toBeEmptyDOMElement()
  })
})
