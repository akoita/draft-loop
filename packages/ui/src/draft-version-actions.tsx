import { t } from "@lingui/core/macro";
import { useEffect, useRef, useState } from "react";

import {
  type DraftVersionFormat,
  draftVersionExport,
  draftVersionFileName,
} from "./draft-version-export.js";
import { HostReviewShare } from "./host-panels.js";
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

function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <rect x="8" y="8" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"
        stroke="currentColor"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path
        d="m5 12.5 4.5 4.5L19 7.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M12 4v11m-5-5 5 5 5-5M5 20h14"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MoreIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <circle cx="5" cy="12" r="1.7" />
      <circle cx="12" cy="12" r="1.7" />
      <circle cx="19" cy="12" r="1.7" />
    </svg>
  );
}

/**
 * Copy and Download for one draft version (#3425), for investigation before export: a small pill
 * of icon buttons in the column header. Copy and Download take Markdown; the "More" panel holds
 * plain text, the unsaved-edits choice (only for the draft being edited) and the draft-only hint.
 */
export function DraftVersionActions({
  artifact,
  runId,
  unsavedText,
  current = false,
}: {
  readonly artifact: ReviewArtifact;
  readonly runId: string;
  /** The unsaved text of a block; only for the draft the person is editing. */
  readonly unsavedText?: (blockId: string, saved: string) => string;
  /** The draft under review, the one version a person can share; not an earlier one beside it. */
  readonly current?: boolean;
}) {
  const [withEdits, setWithEdits] = useState(false);
  const [copied, setCopied] = useState<"done" | "failed" | undefined>(undefined);
  const moreRef = useRef<HTMLDetailsElement>(null);
  const version = artifact.version;
  const content = (format: DraftVersionFormat) =>
    draftVersionExport({
      artifact,
      runId,
      format,
      madeAt: new Date().toISOString(),
      ...(withEdits && unsavedText !== undefined ? { blockText: unsavedText } : {}),
    });
  const copy = async (format: DraftVersionFormat) => {
    try {
      await navigator.clipboard.writeText(content(format));
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  };
  const download = (format: DraftVersionFormat) =>
    saveText(content(format), draftVersionFileName(runId, version, format), format);
  const closeMore = () => {
    if (moreRef.current !== null) moreRef.current.open = false;
  };

  // The check mark on Copy goes back to the copy icon after a moment.
  useEffect(() => {
    if (copied !== "done") return;
    const timer = setTimeout(() => setCopied(undefined), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  // The More panel closes on Escape (focus back on its button) and on a press outside it.
  useEffect(() => {
    const more = moreRef.current;
    if (more === null) return;
    const onPointerDown = (event: PointerEvent) => {
      if (more.open && !more.contains(event.target as Node)) more.open = false;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !more.open) return;
      more.open = false;
      more.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    more.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      more.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <fieldset className="draft-version-actions">
      <legend className="sr-only">{t`Copy or download v${version}`}</legend>
      <button
        className="draft-version-icon"
        type="button"
        aria-label={t`Copy v${version} as Markdown`}
        title={t`Copy v${version} as Markdown`}
        onClick={() => void copy("markdown")}
      >
        {copied === "done" ? <CheckIcon /> : <CopyIcon />}
      </button>
      <button
        className="draft-version-icon"
        type="button"
        aria-label={t`Download v${version} as Markdown`}
        title={t`Download v${version} as Markdown`}
        onClick={() => download("markdown")}
      >
        <DownloadIcon />
      </button>
      {current ? (
        <HostReviewShare runId={runId} version={version} unsaved={unsavedText !== undefined} />
      ) : null}
      <details className="draft-version-more" ref={moreRef}>
        <summary
          className="draft-version-icon"
          aria-label={t`More ways to copy v${version}`}
          title={t`More ways to copy v${version}`}
        >
          <MoreIcon />
        </summary>
        <div className="draft-version-panel">
          <button
            type="button"
            onClick={() => {
              void copy("text");
              closeMore();
            }}
          >
            {t`Copy as plain text`}
          </button>
          <button
            type="button"
            onClick={() => {
              download("text");
              closeMore();
            }}
          >
            {t`Download as plain text (.txt)`}
          </button>
          {unsavedText === undefined ? null : (
            <>
              <hr />
              <label>
                <input
                  type="checkbox"
                  checked={withEdits}
                  onChange={(event) => setWithEdits(event.target.checked)}
                />{" "}
                {t`Include my unsaved edits`}
              </label>
            </>
          )}
          <hr />
          <p>{t`For checking only: the file is marked as a draft. Export the CV from the Export step.`}</p>
        </div>
      </details>
      <span
        className={copied === "failed" ? "draft-version-status" : "sr-only"}
        role="status"
        aria-live="polite"
      >
        {copied === "done"
          ? t`Copied.`
          : copied === "failed"
            ? t`Copying failed; use Download instead.`
            : ""}
      </span>
    </fieldset>
  );
}
