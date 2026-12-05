// The reports slice's public surface (AD-2): code outside the slice imports
// from here only.
export {
  createTermAction,
  finalizeReportUploadAction,
  openReportFileAction,
  replaceReportFileAction,
  setReportWindowAction,
} from "./actions"
export type {
  OpenReportFileResult,
  ReportCommandState,
  ReportUploadResult,
} from "./actions"
export { ReportSlot } from "./components/report-slot"
export { ReportWindowForm } from "./components/report-window-form"
export { StartSemesterForm } from "./components/start-semester-form"
export { canCreateReport, getCurrentTerm, getReportSlot } from "./queries"
export type {
  CurrentTerm,
  ReportItem,
  ReportSlotData,
  ReportStatus,
} from "./queries"
export { formatWindowTime, termLabel, windowStatus } from "./terms"
