import { t } from "@lingui/core/macro";
import { type ReactNode, type RefObject, useEffect, useRef } from "react";

import {
  type ApplicationJobSource,
  type ApplicationStepId,
  type ApplicationStepState,
  applicationJobStepNote,
  applicationStepIds,
  applicationStepStatusText,
  plainBlockedStepText,
  plainStepTitles,
} from "./application-steps-model.js";
import { useShowEverything } from "./display-preference.js";
import { OpenJobReplacement } from "./job-replacement.js";

export interface ApplicationStepsViewProps {
  readonly steps: readonly ApplicationStepState[];
  /** Each step's content: the controls that finish it, with at most one primary action. */
  readonly content: Readonly<Record<ApplicationStepId, ReactNode>>;
  /** The application's name, shown on the current step so a long page still says which one. */
  readonly applicationName?: string;
  /** Redakloop is reading the job now, so the steps after it wait for Redakloop. */
  readonly readingJob?: boolean;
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
  readingJob = false,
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
                  ? plainBlockedStepText(steps, step.number, readingJob)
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

export interface ApplicationJobStepProps {
  /** DOM id the start checklist scrolls to. */
  readonly id: string;
  readonly ready: boolean;
  /** An approved job page is already the source: it can only be replaced. */
  readonly source?: ApplicationJobSource;
  /** The requirements brief and its review. */
  readonly children: ReactNode;
  /** Opens the dialog that adds or replaces the job; absent when the job cannot change here. */
  readonly onReplace?: () => void;
}

/**
 * The job step: the requirements brief and its review, then the button that adds or replaces the
 * job description. The requirements come first once the job is set, so the step's next action is
 * the first thing in it.
 */
export function ApplicationJobStep({
  id,
  ready,
  source = "document",
  children,
  onReplace,
}: ApplicationJobStepProps) {
  const plain = !useShowEverything();
  const sourceSet = ready || source === "approved-page";
  return (
    <div id={id} className="application-step-job">
      {/* On the simple path the requirements found say that the job is in. */}
      {plain && ready ? null : (
        <p className="setup-note">{applicationJobStepNote(source, ready)}</p>
      )}
      <OpenJobReplacement.Provider value={onReplace ?? null}>
        {children}
      </OpenJobReplacement.Provider>
      {onReplace === undefined ? null : (
        <button
          className={`button ${!sourceSet ? "button-primary" : plain ? "button-quiet" : "button-outline"} job-replace-button`}
          type="button"
          onClick={onReplace}
        >
          {sourceSet ? t`Replace the job description` : t`Add job description`}
        </button>
      )}
    </div>
  );
}
