import { z } from "zod"

import { DOCUMENT_TYPES, MAX_UPLOAD_BYTES } from "./limits"

export const uploadIdSchema = z.uuid()

export const uploadStartSchema = z.object({
  purpose: z.enum(["report"]),
  fileName: z.string().min(1).max(255),
  size: z.number().int().min(1).max(MAX_UPLOAD_BYTES),
  type: z.enum(DOCUMENT_TYPES),
  /** The report a replace is for; absent for a first upload. */
  targetId: z.uuid().optional(),
})

export type UploadStartInput = z.infer<typeof uploadStartSchema>
