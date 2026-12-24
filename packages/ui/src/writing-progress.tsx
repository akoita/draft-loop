import { t } from "@lingui/core/macro";

import { formatElapsedDuration } from "./elapsed-duration.js";
import type { WritingStep, WritingStepState } from "./writing-progress-model.js";

export interface WritingProgressProps {
  readonly steps: readonly WritingStep[];
  /** How long the current step has been at work. */
  readonly elapsedMs: number;
  /** Stops the run; absent on a run the person cannot act on. */
  readonly onStop?: () => void;
  readonly stopping?: boolean;
}

function stateWord(state: WritingStepState): string {
  switch (state) {
    case "done":
      return t`Done`;
    case "current":
      return t`In progress`;
    case "next":
      return t`Not started`;
  }
}

/** What happens while a CV is written: the steps, who is at work and that waiting is all it takes. */
export function WritingProgress({
  steps,
  elapsedMs,
  onStop,
  stopping = false,
}: WritingProgressProps) {
  const current = steps.find((step) => step.state === "current");
  return (
    <section className="panel writing-progress" aria-labelledby="writing-progress-title">
      <h2 id="writing-progress-title">{t`Writing your CV`}</h2>
      <p className="writing-progress-copy">{t`Nothing to do yet. You can close this page, Redakloop keeps going.`}</p>
      {/* Only the step is announced; the elapsed time beside it would speak every second. */}
      <p className="sr-only" role="status">
        {current === undefined ? "" : `${current.title}. ${current.detail ?? ""}`}
      </p>
      <ol>
        {steps.map((step) => (
          <li
            key={step.id}
            className={`writing-step writing-step-${step.state}`}
            {...(step.state === "current" ? { "aria-current": "step" as const } : {})}
          >
            <span className="writing-step-mark" aria-hidden="true">
              {step.state === "done" ? "✓" : null}
            </span>
            <span className="writing-step-title">
              {step.title}
              <span className="sr-only">: {stateWord(step.state)}</span>
            </span>
            {step.detail === undefined ? null : (
              <span className="writing-step-detail">
                {step.detail} · {formatElapsedDuration(elapsedMs)}
              </span>
            )}
          </li>
        ))}
      </ol>
      {onStop === undefined ? null : (
        <button
          className="button button-outline"
          type="button"
          disabled={stopping}
          onClick={onStop}
        >
          {stopping ? t`Stopping…` : t`Stop`}
        </button>
      )}
    </section>
  );
}
