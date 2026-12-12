// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { StorageMeter } from "./storage-meter"

afterEach(cleanup)

const MB = 1024 * 1024
const storage = (usedMb: number, reports: number) => ({
  usedBytes: usedMb * MB,
  limitBytes: 400 * MB,
  storedReports: reports,
  averageBytes: 4 * MB,
})

const fill = (container: HTMLElement) =>
  container.querySelector<HTMLElement>("[data-fill]")

describe("StorageMeter", () => {
  it("reads the figures as text with the estimate from 10 reports", () => {
    const { container } = render(<StorageMeter storage={storage(212, 12)} />)

    expect(
      screen.getByText(/212 \/ 400 MB/, { selector: "p" })
    ).toHaveTextContent(
      "212 / 400 MB · about 47 more reports at the current average"
    )
    expect(fill(container)).toHaveAttribute("data-fill", "normal")
    expect(fill(container)).toHaveStyle({ width: "53%" })
  })

  it("drops the estimate under 10 reports", () => {
    render(<StorageMeter storage={storage(212, 9)} />)

    expect(screen.getByText("212 / 400 MB")).toBeInTheDocument()
    expect(screen.queryByText(/more reports/)).not.toBeInTheDocument()
  })

  it("turns to the attention color at 80%", () => {
    const { container } = render(<StorageMeter storage={storage(320, 12)} />)

    expect(fill(container)).toHaveAttribute("data-fill", "attention")
  })
})
