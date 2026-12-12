// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { Checkbox } from "./checkbox"

afterEach(cleanup)

describe("Checkbox", () => {
  it("draws a minus, not a check, when indeterminate", () => {
    const { container } = render(<Checkbox checked="indeterminate" />)
    expect(container.querySelector("svg.lucide-minus")).toBeInTheDocument()
    expect(container.querySelector("svg.lucide-check")).not.toBeInTheDocument()
  })

  it("draws a check when checked", () => {
    const { container } = render(<Checkbox checked />)
    expect(container.querySelector("svg.lucide-check")).toBeInTheDocument()
  })
})
