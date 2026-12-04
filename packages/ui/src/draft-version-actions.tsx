import { t } from "@lingui/core/macro";
import { useState } from "react";

import {
  type DraftVersionFormat,
  draftVersionExport,
  draftVersionFileName,
} from "./draft-version-export.js";
import type { ReviewArtifact } from "./model.js";

function saveText(content: string, fileName: string, format: DraftVersionFormat): void {
  const type = format === "markdown" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8";
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Copy and Download for one draft version (#3425), for investigation before export. The current
 * draft can take the person's unsaved edits when they tick it; the default leaves them out.
 */
export function DraftVersionActions({
  artifact,
  runId,
  unsavedText,
}: {
  readonly artifact: ReviewArtifact;
  readonly runId: string;
  /** The unsaved text of a block; only for the draft the person is editing. */
  readonly unsavedText?: (blockId: string, saved: string) => string;
}) {
  const [format, setFormat] = useState<DraftVersionFormat>("markdown");
  const [withEdits, setWithEdits] = useState(false);
  const [copied, setCopied] = useState<"done" | "failed" | undefined>(undefined);
  const content = () =>
    draftVersionExport({
      artifact,
      runId,
      format,
      madeAt: new Date().toISOString(),
      ...(withEdits && unsavedText !== undefined ? { blockText: unsavedText } : {}),
    });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(content());
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  };
  return (
    <details className="draft-version-actions">
      <summary>{t`Copy or download v${artifact.version}`}</summary>
      <div className="draft-version-actions-items">
        <p className="setup-note">{t`For investigation: the file says it is a draft, not approved. Exporting the CV is still the Export step.`}</p>
        <fieldset className="draft-version-format">
          <legend className="sr-only">{t`Format`}</legend>
          <label>
            <input
              type="radio"
              name={`draft-format-${artifact.id}`}
              checked={format === "markdown"}
              onChange={() => setFormat("markdown")}
            />{" "}
            {t`Markdown`}
          </label>
          <label>
            <input
              type="radio"
              name={`draft-format-${artifact.id}`}
              checked={format === "text"}
              onChange={() => setFormat("text")}
            />{" "}
            {t`Plain text`}
          </label>
        </fieldset>
        {unsavedText === undefined ? null : (
          <label className="draft-version-edits">
            <input
              type="checkbox"
              checked={withEdits}
              onChange={(event) => setWithEdits(event.target.checked)}
            />{" "}
            {t`With my unsaved edits`}
          </label>
        )}
        <div className="draft-version-buttons">
          <button
            className="button button-outline button-small"
            type="button"
            onClick={() => void copy()}
          >
            {t`Copy`}
          </button>
          <button
            className="button button-outline button-small"
            type="button"
            onClick={() =>
              saveText(content(), draftVersionFileName(runId, artifact.version, format), format)
            }
          >
            {t`Download`}
          </button>
        </div>
        <p className="setup-note" role="status" aria-live="polite">
          {copied === "done"
            ? t`Copied.`
            : copied === "failed"
              ? t`Copying failed; use Download instead.`
              : ""}
        </p>
      </div>
    </details>
  );
}
