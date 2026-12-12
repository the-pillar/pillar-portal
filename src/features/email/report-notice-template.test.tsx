import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/env.client", () => ({
  clientEnv: { NEXT_PUBLIC_SITE_URL: "https://portal.pillar.example" },
}))

import { renderEmail } from "./render"
import { templates } from "./templates"

const payload = (note: string) => ({
  report_id: "00000000-0000-4000-e501-000000000001",
  school_year: "2026-2027",
  semester: "1st_sem",
  by_name: "Rica Santos",
  note_excerpt: note,
  revision_note_at: "2026-12-03T01:02:03.123456Z",
})

describe("the report notice template", () => {
  it("is registered as `report_notice`", () => {
    expect(Object.keys(templates)).toContain("report_notice")
  })

  it("renders the subject, heading, semester, reviewer, note, link and no sign-off", async () => {
    const email = await renderEmail(
      "report_notice",
      payload("Missing: signature")
    )

    expect(email.subject).toBe("Your report needs revision")
    expect(email.html).toContain("Your report needs revision")
    expect(email.html).toContain(
      "Rica Santos sent back your 1st semester 2026-2027 report with a note:"
    )
    expect(email.html).toContain("Missing: signature")
    expect(email.html).toContain("Open My report")
    expect(email.html).toContain(
      'href="https://portal.pillar.example/dashboard/report"'
    )
    expect(email.html).not.toContain("For an empowered press.")
  })

  it("passes the ellipsis of a cut note through and keeps line breaks", async () => {
    const email = await renderEmail(
      "report_notice",
      payload("First.\nSecond, too long…")
    )
    expect(email.html).toMatch(/First\.(<!-- -->)?<br\/?>(<!-- -->)?Second/)
    expect(email.html).toContain("too long…")
  })

  it("throws on a payload without an excerpt", async () => {
    await expect(
      renderEmail("report_notice", { by_name: "B" })
    ).rejects.toThrow("email.render_failed")
  })
})
