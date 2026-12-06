import { describe, expect, it } from "vitest"

import { DOCX_TYPE, MAX_UPLOAD_BYTES, PDF_TYPE } from "./limits"
import { uploadStartSchema } from "./schemas"

const GOOD = {
  purpose: "report",
  fileName: "report.pdf",
  size: 3_000_000,
  type: PDF_TYPE,
}

describe("uploadStartSchema", () => {
  it("accepts a PDF and a DOCX within the limit", () => {
    expect(uploadStartSchema.safeParse(GOOD).success).toBe(true)
    expect(
      uploadStartSchema.safeParse({ ...GOOD, type: DOCX_TYPE, size: 1 }).success
    ).toBe(true)
    expect(
      uploadStartSchema.safeParse({ ...GOOD, size: MAX_UPLOAD_BYTES }).success
    ).toBe(true)
  })

  it("takes an optional uuid target, and refuses anything else", () => {
    const id = "11111111-1111-4111-8111-111111111111"
    expect(uploadStartSchema.safeParse({ ...GOOD, targetId: id }).success).toBe(
      true
    )
    expect(
      uploadStartSchema.safeParse({ ...GOOD, targetId: "x" }).success
    ).toBe(false)
  })

  it("refuses an unknown purpose, type, empty or oversize file and a bad name", () => {
    for (const bad of [
      { ...GOOD, purpose: "photo" },
      { ...GOOD, type: "image/jpeg" },
      { ...GOOD, size: 0 },
      { ...GOOD, size: MAX_UPLOAD_BYTES + 1 },
      { ...GOOD, size: 1.5 },
      { ...GOOD, fileName: "" },
      { ...GOOD, fileName: "a".repeat(256) },
    ]) {
      expect(uploadStartSchema.safeParse(bad).success).toBe(false)
    }
  })
})
