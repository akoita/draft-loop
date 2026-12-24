import { t } from "@lingui/core/macro";
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";

import {
  type ApplicationJobSource,
  type ApplicationStepId,
  type ApplicationStepState,
  applicationJobStepNote,
  applicationStepIds,
  applicationStepStatusText,
  plainStepTitles,
} from "./application-steps-model.js";
import { useShowEverything } from "./display-preference.js";
import { CloseJobReplacement, OpenJobReplacement } from "./job-replacement.js";

export interface ApplicationStepsViewProps {
  readonly steps: readonly ApplicationStepState[];
  /** Each step's content: the controls that finish it, with at most one primary action. */
  readonly content: Readonly<Record<ApplicationStepId, ReactNode>>;
  /** The application's name, shown on the current step so a long page still says which one. */
  readonly applicationName?: string;
}

/**
 * Brings the current step into view and moves the focus to its heading when the steps open, so
 * an application resumes at its first unfinished step. It runs once per open, not on every
 * render: finishing a step later never moves the focus.
 */
export function useCurrentStepOnOpen(
  listRef: RefObject<HTMLOListElement | null>,
  enabled = true,
): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the opening moves the focus; a display switch later does not.
  useEffect(() => {
    if (enabled) focusCurrentStep(listRef.current);
  }, [listRef]);
}

/** Scrolls to the current step's heading and focuses it; false when no step is current. */
export function focusCurrentStep(list: Pick<ParentNode, "querySelector"> | null): boolean {
  const step = list?.querySelector<HTMLElement>('[aria-current="step"]') ?? null;
  const heading = step?.querySelector<HTMLElement>("h3") ?? null;
  if (step === null || heading === null) return false;
  // The whole step comes into view, its border included; the focus goes to its heading.
  step.scrollIntoView?.({ block: "start" });
  heading.focus({ preventScroll: true });
  return true;
}

/**
 * The application screen as three numbered steps, top to bottom. Each step states whether it is
 * done, the current step or blocked, and the current one carries `aria-current="step"`.
 */
export function ApplicationStepsView({
  steps,
  content,
  applicationName,
}: ApplicationStepsViewProps) {
  const listRef = useRef<HTMLOListElement | null>(null);
  // The whole simple page fits a screen, so opening it scrolls nowhere.
  const plain = !useShowEverything();
  useCurrentStepOnOpen(listRef, !plain);
  return (
    <ol className={`application-steps${plain ? " application-steps-plain" : ""}`} ref={listRef}>
      {steps.map((step) => {
        const id = applicationStepIds[step.id];
        const titleId = `${id}-title`;
        const current = step.status.kind === "current";
        return (
          <li
            key={step.id}
            id={id}
            className={`application-step application-step-${step.status.kind}`}
            aria-labelledby={titleId}
            {...(current ? { "aria-current": "step" as const } : {})}
          >
            <div className="application-step-head">
              <h3 id={titleId} {...(current ? { tabIndex: -1 } : {})}>
                <span className="application-step-number">
                  {plain && step.status.kind === "done" ? (
                    <span aria-hidden="true">✓</span>
                  ) : (
                    step.number
                  )}
                </span>{" "}
                {plain ? plainStepTitles()[step.id] : step.title}
              </h3>
              <p
                className={
                  plain && step.status.kind !== "blocked" ? "sr-only" : "application-step-status"
                }
              >
                {plain && step.status.kind === "blocked"
                  ? t`Finish the steps above first.`
                  : applicationStepStatusText(step.status)}
              </p>
              {current && !plain && applicationName !== undefined ? (
                <p className="application-step-subject">{t`Application: ${applicationName}`}</p>
              ) : null}
            </div>
            <div className="application-step-body">{content[step.id]}</div>
          </li>
        );
      })}
    </ol>
  );
}

export interface JobDescriptionInputsProps {
  readonly ready: boolean;
  readonly url: string;
  readonly onUrlChange: (url: string) => void;
  /** Opens the file picker; absent when the host cannot add files, which hides its button. */
  readonly onChooseFile?: () => void;
  /** Fetches the URL after review; absent when the host cannot add URLs. */
  readonly onFetchUrl?: () => void;
}

/** The ways to give the job description: a file, or a public URL fetched after review. */
export function JobDescriptionInputs({
  ready,
  url,
  onUrlChange,
  onChooseFile,
  onFetchUrl,
}: JobDescriptionInputsProps) {
  return (
    <>
      {onChooseFile === undefined ? null : (
        <button className="button button-quiet" type="button" onClick={onChooseFile}>
          {ready ? t`Replace job description` : t`Add job description`}
        </button>
      )}
      <label className="url-input-label">
        <span>{onChooseFile === undefined ? t`Job page address` : t`Or provide a public URL`}</span>
        <input
          className="url-input"
          type="url"
          placeholder={t`https://…`}
          value={url}
          onChange={(event) => onUrlChange(event.target.value)}
          aria-label={t`Target job description URL`}
        />
      </label>
      <button
        className="button button-outline"
        type="button"
        disabled={onFetchUrl === undefined || url.trim() === ""}
        onClick={() => onFetchUrl?.()}
      >{t`Review and fetch job URL`}</button>
    </>
  );
}

export interface ApplicationJobStepProps {
  /** DOM id the start checklist scrolls to. */
  readonly id: string;
  readonly ready: boolean;
  /** An approved job page is already the source: the inputs then only replace it. */
  readonly source?: ApplicationJobSource;
  /** The job description inputs, folded once the job description is added. */
  readonly children: readonly [ReactNode, ReactNode];
  /**
   * Opens the replacement dialog, filled with the current job. With it, a set job is replaced
   * there and the folded inputs are not shown.
   */
  readonly onReplace?: () => void;
}

/**
 * The job step: the job description inputs, then the requirements brief and its review. Once the
 * job description is set, the requirements come first and replacing the job folds below them, so
 * the step's next action is the first thing in it.
 */
export function ApplicationJobStep({
  id,
  ready,
  source = "document",
  children: [inputs, requirements],
  onReplace,
}: ApplicationJobStepProps) {
  const plain = !useShowEverything();
  const sourceSet = ready || source === "approved-page";
  const [replacing, setReplacing] = useState(false);
  const replacement = useRef<HTMLDetailsElement>(null);
  const openReplacement = useCallback(() => {
    setReplacing(true);
    // After the inputs show, bring them into view and put the focus on their summary.
    requestAnimationFrame(() => {
      const summary = replacement.current?.querySelector("summary");
      summary?.scrollIntoView({ block: "nearest" });
      summary?.focus();
    });
  }, []);
  const closeReplacement = useCallback(() => {
    setReplacing(false);
    replacement.current?.querySelector("summary")?.focus();
  }, []);
  return (
    <div id={id} className="application-step-job">
      {/* On the simple path the requirements found say that the job is in. */}
      {plain && ready ? null : (
        <p className="setup-note">{applicationJobStepNote(source, ready)}</p>
      )}
      {sourceSet && onReplace !== undefined ? (
        <>
          <OpenJobReplacement.Provider value={onReplace}>
            {requirements}
          </OpenJobReplacement.Provider>
          <button
            className={`button ${plain ? "button-quiet" : "button-outline"} job-replace-button`}
            type="button"
            onClick={onReplace}
          >
            {t`Replace the job description`}
          </button>
        </>
      ) : sourceSet ? (
        <>
          <OpenJobReplacement.Provider value={openReplacement}>
            {requirements}
          </OpenJobReplacement.Provider>
          <details
            ref={replacement}
            className="setup-details"
            open={replacing}
            onToggle={(event) => setReplacing(event.currentTarget.open)}
          >
            <summary>{t`Replace the job description`}</summary>
            <CloseJobReplacement.Provider value={closeReplacement}>
              {inputs}
            </CloseJobReplacement.Provider>
            <button className="button button-quiet" type="button" onClick={closeReplacement}>
              {t`Keep the current job description`}
            </button>
          </details>
        </>
      ) : (
        <>
          <div className="application-job-inputs">{inputs}</div>
          {requirements}
        </>
      )}
    </div>
  );
}
