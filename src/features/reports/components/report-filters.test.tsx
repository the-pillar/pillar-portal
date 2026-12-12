// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import { Suspense, use, useState } from "react"
import { act, cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))

import type { TermOption } from "../report-table"
import { ReportFilterBar } from "./report-filters"

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const T1: TermOption = {
  id: "t1",
  academicYear: "2025-2026",
  semester: "2nd_sem",
  isCurrent: false,
}
const T2: TermOption = {
  id: "t2",
  academicYear: "2026-2027",
  semester: "1st_sem",
  isCurrent: true,
}
const T3: TermOption = {
  id: "t3",
  academicYear: "2026-2027",
  semester: "2nd_sem",
  isCurrent: false,
}

const CHIPS = [
  { value: "all", label: "All", count: 84 },
  { value: "not_submitted", label: "Not submitted", count: 25 },
  { value: "submitted", label: "Submitted", count: 38 },
]

function bar(
  over: Partial<{
    term: TermOption
    section: string
    status: "all" | "submitted"
  }> = {}
) {
  return (
    <ReportFilterBar
      terms={[T3, T2, T1]}
      current={T2}
      filters={{ term: T2, section: "all", status: "all", ...over }}
      sections={[
        { value: "layout", label: "Layout" },
        { value: "editorial_board", label: "Editorial Board" },
      ]}
      chips={CHIPS}
    />
  )
}

describe("ReportFilterBar", () => {
  it("shows the selects at the URL's values and the chips with counts", () => {
    render(bar())

    expect(screen.getByLabelText("Academic year")).toHaveValue("2026-2027")
    expect(screen.getByLabelText("Semester")).toHaveValue("1st_sem")
    expect(screen.getByLabelText("Section")).toHaveValue("all")
    expect(
      screen.getByRole("radiogroup", { name: "Filter reports by status" })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("radio", { name: "Not submitted, 25 members" })
    ).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: "All, 84 members" })).toBeChecked()
  })

  it("pushes the section to the URL, keeping the status and resetting the page", async () => {
    render(bar({ status: "submitted" }))

    await userEvent.selectOptions(screen.getByLabelText("Section"), "layout")

    expect(push).toHaveBeenCalledExactlyOnceWith(
      "/admin/reports?section=layout&status=submitted",
      { scroll: false }
    )
  })

  it("pushes a status chip to the URL", async () => {
    render(bar())

    await userEvent.click(screen.getByRole("radio", { name: /^Submitted/ }))

    expect(push).toHaveBeenCalledExactlyOnceWith(
      "/admin/reports?status=submitted",
      { scroll: false }
    )
  })

  it("pushes another semester with its year", async () => {
    render(bar())

    await userEvent.selectOptions(screen.getByLabelText("Semester"), "2nd_sem")

    expect(push).toHaveBeenCalledExactlyOnceWith(
      "/admin/reports?year=2026-2027&semester=2nd_sem",
      { scroll: false }
    )
  })

  it("offers only the semesters its year has, and picks one that exists on a year change", async () => {
    render(bar({ term: T3 }))
    expect(
      screen
        .getAllByRole("option", { name: /semester$/ })
        .map((o) => o.textContent)
    ).toEqual(["1st semester", "2nd semester"])

    await userEvent.selectOptions(
      screen.getByLabelText("Academic year"),
      "2025-2026"
    )

    expect(push).toHaveBeenCalledExactlyOnceWith(
      "/admin/reports?year=2025-2026&semester=2nd_sem",
      { scroll: false }
    )
  })

  it("pushes without scrolling to the top", async () => {
    render(bar())

    await userEvent.click(screen.getByRole("radio", { name: /^Submitted/ }))

    expect(push).toHaveBeenCalledWith("/admin/reports?status=submitted", {
      scroll: false,
    })
  })

  it("builds a second change on the first and keeps the choices while the page loads", async () => {
    // A navigation that hasn't committed: the transition stays pending and
    // the `filters` prop keeps its old value.
    const never = new Promise<void>(() => {})
    let navigate: (href: string) => void = () => {}
    function Pending() {
      const [href, setHref] = useState<string | null>(null)
      navigate = setHref
      if (href) use(never)
      return null
    }
    push.mockImplementation((href: string) => navigate(href))
    render(
      <Suspense fallback={null}>
        {bar()}
        <Pending />
      </Suspense>
    )

    await act(async () => {
      await userEvent.selectOptions(screen.getByLabelText("Section"), "layout")
    })
    await act(async () => {
      await userEvent.click(screen.getByRole("radio", { name: /^Submitted/ }))
    })

    expect(push).toHaveBeenLastCalledWith(
      "/admin/reports?section=layout&status=submitted",
      { scroll: false }
    )
    expect(screen.getByLabelText("Section")).toHaveValue("layout")
    expect(screen.getByRole("radio", { name: /^Submitted/ })).toBeChecked()
  })
})
