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

type Raw = Readonly<Record<string, unknown>>;

const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;

function record(value: unknown): Raw | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Raw)
    : undefined;
}

function onlyKeys(value: Raw, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function identifier(value: unknown): string | undefined {
  return typeof value === "string" && identifierPattern.test(value) ? value : undefined;
}

function format(value: unknown): FindingsReportFormat | undefined {
  return (findingsReportFormats as readonly unknown[]).includes(value)
    ? (value as FindingsReportFormat)
    : undefined;
}

export function validateFindingsReportDownloadInput(
  value: unknown,
): FindingsReportDownloadInput | undefined {
  const raw = record(value);
  if (raw === undefined || !onlyKeys(raw, ["workspaceId", "runId", "format"])) return undefined;
  const workspaceId = identifier(raw.workspaceId);
  const runId = identifier(raw.runId);
  const chosen = format(raw.format);
  return workspaceId === undefined || runId === undefined || chosen === undefined
    ? undefined
    : { workspaceId, runId, format: chosen };
}

export function normalizeFindingsReportDownloadResult(
  value: unknown,
): FindingsReportDownloadResult | undefined {
  const raw = record(value);
  if (raw === undefined || !onlyKeys(raw, ["runId", "format"])) return undefined;
  const runId = identifier(raw.runId);
  const chosen = format(raw.format);
  return runId === undefined || chosen === undefined ? undefined : { runId, format: chosen };
}
