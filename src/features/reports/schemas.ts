import { z } from "zod"

import { DATETIME_LOCAL_PATTERN, phtInputToUtc } from "@/lib/time"

import { SEMESTERS } from "./terms"

const YEAR_PATTERN = /^(\d{4})-(\d{4})$/

/** A new semester: school year "2026-2027" and the semester. */
export const termCreateSchema = z.object({
  academicYear: z
    .string()
    .trim()
    .refine((year) => {
      const match = YEAR_PATTERN.exec(year)
      return match !== null && Number(match[2]) === Number(match[1]) + 1
    }, "reports.invalid_year"),
  semester: z.enum(SEMESTERS as [string, ...string[]]),
})

export type TermCreateInput = z.infer<typeof termCreateSchema>

function instantOf(value: string): number | null {
  try {
    return phtInputToUtc(value).getTime()
  } catch {
    return null
  }
}

/**
 * The collection window as entered: two Philippine-time datetime-local
 * values, the second after the first.
 */
export const reportWindowSchema = z
  .object({
    opensAt: z.string().regex(DATETIME_LOCAL_PATTERN),
    closesAt: z.string().regex(DATETIME_LOCAL_PATTERN),
  })
  .superRefine((input, ctx) => {
    const opens = instantOf(input.opensAt)
    const closes = instantOf(input.closesAt)
    if (opens === null || closes === null) {
      ctx.addIssue({ code: "custom", path: ["opensAt"], message: "invalid" })
    } else if (closes <= opens) {
      ctx.addIssue({
        code: "custom",
        path: ["closesAt"],
        message: "reports.window_order",
      })
    }
  })

export type ReportWindowInput = z.infer<typeof reportWindowSchema>

/** The id a report upload's finalize takes. */
export const reportUploadIdSchema = z.uuid()

/** The report a replace is for and the file version the member saw. */
export const replaceTargetSchema = z.object({
  reportId: z.uuid(),
  fileVersion: z.number().int().min(1),
})

export const reportIdSchema = z.uuid()

/** The longest revision note the database accepts. */
export const REVIEW_NOTE_MAX = 5000

/** The report and file version a reviewer opened. */
export const acceptReportSchema = z.object({
  reportId: z.uuid(),
  fileVersion: z.number().int().min(1),
})

/** Send back: the same, plus the note (trimmed, 1 to 5,000 characters). */
export const sendBackReportSchema = acceptReportSchema.extend({
  note: z.string().trim().min(1).max(REVIEW_NOTE_MAX),
})

/**
 * The export request: report ids, each once. Over 100 is the database's and
 * the route's `reports.export_too_many`, not a malformed body, so the schema
 * only bounds the array against abuse.
 */
export const exportRequestSchema = z
  .object({
    ids: z.array(z.uuid()).min(1).max(1000),
  })
  .strict()
  .refine((input) => new Set(input.ids).size === input.ids.length, {
    path: ["ids"],
    message: "ids must not repeat",
  })

export type ExportRequest = z.infer<typeof exportRequestSchema>
