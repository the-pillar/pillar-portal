import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/env.client", () => ({
  clientEnv: { NEXT_PUBLIC_SITE_URL: "https://portal.pillar.example" },
}))

import { renderEmail } from "./render"
import { templates } from "./templates"

const TASK = "00000000-0000-4000-a100-000000000001"
const payload = (note: string) => ({
  task_id: TASK,
  title: "Library hours",
  by_name: "Rica Santos",
  note_excerpt: note,
  revision_note_at: "2026-12-03T01:02:03.123456Z",
})

describe("the sent back template", () => {
  it("is registered as `sent_back`", () => {
    expect(Object.keys(templates)).toContain("sent_back")
  })

  it("renders the subject, body lines, link and no sign-off", async () => {
    const email = await renderEmail("sent_back", payload("Fix the lede."))

    expect(email.subject).toBe("Sent back: Library hours")
    expect(email.html).toContain(
      "Rica Santos sent back Library hours with a note:"
    )
    expect(email.html).toContain("Fix the lede.")
    expect(email.html).toContain(
      "Read the full note and update your work there."
    )
    expect(email.html).toContain("Open the task")
    expect(email.html).toContain(
      `href="https://portal.pillar.example/dashboard/tasks/${TASK}"`
    )
    expect(email.html).not.toContain("For an empowered press.")
    expect(email.text).toContain("Fix the lede.")
  })

  it("passes the ellipsis of a cut note through", async () => {
    const email = await renderEmail("sent_back", payload("Too long…"))
    expect(email.html).toContain("Too long…")
  })

  it("keeps a multi-line note's line breaks", async () => {
    const email = await renderEmail("sent_back", payload("First.\nSecond."))
    expect(email.html).toMatch(/First\.(<!-- -->)?<br\/?>(<!-- -->)?Second\./)
    expect(email.text).toMatch(/First\.\s*\n?\s*Second\./)
  })

  it("throws on a payload without an excerpt", async () => {
    await expect(
      renderEmail("sent_back", { task_id: TASK, title: "T", by_name: "B" })
    ).rejects.toThrow("email.render_failed")
  })
})
