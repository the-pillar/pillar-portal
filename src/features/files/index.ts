// The files slice's public surface (AD-2): code outside the slice imports from
// here only.
export { startUploadAction } from "./actions"
export type { StartUploadResult } from "./actions"
export { FileUploader } from "./components/file-uploader"
export type { UploadResult } from "./components/file-uploader"
export { fileErrorMessage, FILE_ERROR_COPY } from "./errors"
export type { FileErrorCode } from "./errors"
export { deleteStoredFile, discardUpload, promoteUpload } from "./promote"
export { createSignedReadUrl, readStoredFile } from "./read-url"
export type { PromoteResult } from "./promote"
export { sweepStaging } from "./sweep"
export { DOCX_TYPE } from "./limits"
