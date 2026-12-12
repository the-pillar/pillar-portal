// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { FilterChips } from "./filter-chips"

afterEach(cleanup)

const CHIPS = [
  { value: "all", label: "All", count: 84 },
  { value: "not_submitted", label: "Not submitted", count: 1 },
]

describe("FilterChips", () => {
  it("names the group and the counts from its props", () => {
    render(
      <FilterChips
        chips={CHIPS}
        value="all"
        onChange={() => {}}
        label="Filter reports by status"
        noun={{ singular: "member", plural: "members" }}
      />
    )

    expect(
      screen.getByRole("radiogroup", { name: "Filter reports by status" })
    ).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: "All, 84 members" })).toBeChecked()
    expect(
      screen.getByRole("radio", { name: "Not submitted, 1 member" })
    ).not.toBeChecked()
  })

  it("announces the chosen count with the noun", async () => {
    const onChange = vi.fn()
    render(
      <FilterChips
        chips={CHIPS}
        value="all"
        onChange={onChange}
        label="Filter reports by status"
        noun={{ singular: "member", plural: "members" }}
      />
    )

    await userEvent.click(screen.getByRole("radio", { name: /Not submitted/ }))

    expect(onChange).toHaveBeenCalledExactlyOnceWith("not_submitted")
    expect(screen.getByRole("status")).toHaveTextContent(
      "Showing 1 member in Not submitted."
    )
  })
})
