import { t } from "@lingui/core/macro";
import { useState } from "react";

import type { FindingsReportFormat } from "./findings-report-contract.js";

export type DownloadFindingsReport = (runId: string, format: FindingsReportFormat) => Promise<void>;

/** The formats in the order the disclosure offers them, each with its visible label. */
export function findingsReportChoices(): readonly {
  readonly format: FindingsReportFormat;
  readonly label: string;
  readonly hint: string;
}[] {
  return [
    { format: "markdown", label: t`Markdown`, hint: t`to read or paste into a chat` },
    { format: "csv", label: t`CSV`, hint: t`for a spreadsheet` },
    { format: "json", label: t`JSON`, hint: t`for tools and agents` },
    {
      format: "zip",
      label: t`Everything for analysis`,
      hint: t`a zip with the report, every draft version and what changed`,
    },
  ];
}

/**
 * Download report on the Findings tab (#3423): a disclosure with one plain button per format.
 * It works in every run state; the file shows the findings as they stand when it is made.
 * Three commands the person tabs through are not a composite menu, so there is no focusgroup
 * or menu role; the items stay in the page flow, so nothing needs positioning on a phone.
 */
export function FindingsReportDownload({
  runId,
  onDownload,
}: {
  readonly runId: string;
  readonly onDownload: DownloadFindingsReport;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const download = async (format: FindingsReportFormat) => {
    setBusy(true);
    setFailed(false);
    try {
      await onDownload(runId, format);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="findings-report-download">
      <summary>{t`Download report`}</summary>
      <div className="findings-report-download-items">
        <p className="setup-note">{t`The findings, decisions and coverage as they stand now, without the draft's text. The zip adds every draft version, marked as not approved.`}</p>
        {findingsReportChoices().map((choice) => (
          <button
            key={choice.format}
            className="button button-outline button-small"
            type="button"
            disabled={busy}
            onClick={() => void download(choice.format)}
          >
            {choice.label} <span className="findings-report-download-hint">{choice.hint}</span>
          </button>
        ))}
        {failed ? (
          <p
            className="setup-note"
            role="alert"
          >{t`The report could not be downloaded. Try again in a moment.`}</p>
        ) : null}
      </div>
    </details>
  );
}
