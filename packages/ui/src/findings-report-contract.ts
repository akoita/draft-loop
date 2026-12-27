/**
 * Bridge contract for downloading a run's findings report (#3423): the host fetches the report
 * the server built and saves it as a file. Only the run, the workspace and the format cross the
 * bridge; the report itself goes straight from the host to the person's file.
 */

/** `zip` is the run for analysis: the report, every draft version and the changes between them. */
export const findingsReportFormats = ["markdown", "csv", "json", "zip"] as const;
export type FindingsReportFormat = (typeof findingsReportFormats)[number];

export interface FindingsReportDownloadInput {
  readonly workspaceId: string;
  readonly runId: string;
  readonly format: FindingsReportFormat;
}

export interface FindingsReportDownloadResult {
  readonly runId: string;
  readonly format: FindingsReportFormat;
}
