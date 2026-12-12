import { plural, t } from "@lingui/core/macro";

import type { ApplicationSummaryView } from "./application-contract.js";
import { useDisplayPreference } from "./display-preference.js";
import {
  type GettingStartedInputs,
  type GettingStartedOther,
  type GettingStartedStep,
  type GettingStartedStepKey,
  gettingStartedView,
} from "./getting-started-model.js";
import { helpSectionForStage, useHelpSection } from "./help-context.js";
import { applicationNeedsYou } from "./home-list-model.js";
import { NextForYou } from "./next-for-you.js";
import { nextForYouView } from "./next-for-you-model.js";
import {
  applicationStageAction,
  applicationStageLabel,
  nextStep,
  nextStepSentence,
} from "./next-step.js";
import { ScreenHint } from "./screen-hint.js";

export interface GettingStartedActions {
  readonly onManageEvidence: () => void;
  readonly onManageProfile: () => void;
  /** Absent when the host cannot create applications; the step then shows no button. */
  readonly onNewApplication?: (() => void) | undefined;
  readonly onOpenApplication: (application: ApplicationSummaryView) => void;
  /** Opens the Applications list on its Needs you filter; absent hides the link. */
  readonly onShowNeedsYou?: (() => void) | undefined;
}

/** The step's detail, led by the application's name when the step opens one. */
function stepDetail(step: GettingStartedStep): string {
  const detail =
    step.key === "review" &&
    step.stage !== undefined &&
    step.stage !== "export" &&
    step.stage !== "done"
      ? applicationStageAction(step.stage)
      : stepText(step.key).detail;
  const name = step.application?.name;
  return name === undefined ? detail : t`${name}: ${detail}`;
}

/** How many other applications the guide names before it only counts them. */
const namedOthers = 3;

/** One line that names the applications the guide does not follow, each with its state. */
function othersLine(others: readonly GettingStartedOther[]): string {
  const names = others
    .slice(0, namedOthers)
    .map(({ application, stage }) => `${application.name} (${applicationStageLabel(stage)})`)
    .join(", ");
  const more = others.length - namedOthers;
  if (more <= 0) return t`Your other applications: ${names}.`;
  const rest = plural(more, { one: "# more", other: "# more" });
  return t`Your other applications: ${names}, and ${rest}.`;
}

function stepText(key: GettingStartedStepKey): { title: string; detail: string; action: string } {
  switch (key) {
    case "career":
      return {
        title: t`Tell us about your career`,
        detail: t`Add a CV or other documents, or tell your story in a conversation.`,
        action: t`Go to Career evidence`,
      };
    case "profile":
      return {
        title: t`Check what we found`,
        detail: t`Read the facts taken from your documents, then confirm or fix them.`,
        action: t`Open Career profile`,
      };
    case "job":
      return {
        title: t`Add the job you want`,
        detail: t`Paste the job description or its link.`,
        action: t`New application`,
      };
    case "review":
      return {
        title: t`Review your CV`,
        detail: t`Read the draft, accept or reject each finding, then approve it.`,
        action: t`Open the application`,
      };
    case "download":
      return {
        title: t`Download it`,
        detail: t`Pick a template and save the file.`,
        action: t`Open the application`,
      };
  }
}

function stepAction(
  step: GettingStartedStep,
  actions: GettingStartedActions,
): (() => void) | undefined {
  switch (step.key) {
    case "career":
      return actions.onManageEvidence;
    case "profile":
      return actions.onManageProfile;
    case "job":
      return actions.onNewApplication;
    case "review":
    case "download": {
      const { application } = step;
      return application === null ? undefined : () => actions.onOpenApplication(application);
    }
  }
}

/**
 * The Getting started guide at the top of Home (#2791). Guided people see one numbered list from
 * their career story to a downloaded CV, each step ticked from the record's real state, with one
 * button on the current step. The review and download steps name the application they follow,
 * and one line names the others. People on the simple view get a one-line offer instead. Once a
 * CV was downloaded, Next for you lists the applications that wait in the guide's place.
 */
export function GettingStarted({
  inputs,
  actions,
}: {
  readonly inputs: GettingStartedInputs;
  readonly actions: GettingStartedActions;
}) {
  const { preference, choose } = useDisplayPreference();
  const loading = inputs.applications.status === "loading" || inputs.evidence.kind === "loading";
  // Home's Quick help opens on the guide section for the next step, in every view.
  useHelpSection(loading ? null : helpSectionForStage(nextStep(inputs).stage));
  if (choose === undefined) return null;
  const view = gettingStartedView(preference, inputs);
  // Once the first journey is done, the applications that wait take the guide's place (#3821).
  const strip =
    !loading && (view.kind === "hidden" || view.kind === "complete")
      ? nextForYouView(preference, inputs)
      : null;
  if (strip?.kind === "strip") {
    return (
      <NextForYou
        view={strip}
        onOpenApplication={actions.onOpenApplication}
        onShowNeedsYou={actions.onShowNeedsYou}
      />
    );
  }
  // Guided keeps a line on Home once the guide is hidden or done, so it never looks like Simple.
  if (view.kind === "hidden") {
    // Guided keeps the next step on Home, worked out like every other guidance surface.
    return loading ? (
      <ScreenHint screen="home" />
    ) : (
      <ScreenHint text={nextStepSentence(nextStep(inputs))} />
    );
  }
  if (view.kind === "offer") {
    return (
      <aside className="getting-started getting-started-offer" aria-label={t`Getting started`}>
        <p>{t`New here? A short step-by-step guide can show you what to do first.`}</p>
        <div className="getting-started-offer-actions">
          <button
            type="button"
            className="button button-outline"
            onClick={() => choose({ mode: "guided", guideHidden: false })}
          >
            {t`Show me the steps`}
          </button>
          <button
            type="button"
            className="link-action"
            onClick={() => choose({ ...preference, guideHidden: true })}
          >
            {t`No thanks`}
          </button>
        </div>
      </aside>
    );
  }
  if (view.kind === "complete") {
    return (
      <aside className="getting-started getting-started-folded" aria-label={t`Getting started`}>
        <p>
          <strong>{t`Getting started`}</strong> ·{" "}
          {t`You have done every step. For your next job, start again at Add the job you want.`}
        </p>
        <div className="getting-started-offer-actions">
          {actions.onNewApplication === undefined ? null : (
            <button
              type="button"
              className="button button-outline"
              onClick={actions.onNewApplication}
            >
              {t`New application`}
            </button>
          )}
          <button
            type="button"
            className="link-action"
            onClick={() => choose({ ...preference, guideHidden: true })}
          >
            {t`Hide the guide`}
          </button>
        </div>
      </aside>
    );
  }
  const total = view.steps.length;
  const progress = t`Step ${view.position} of ${total}`;
  if (view.folded) {
    return (
      <aside className="getting-started getting-started-folded" aria-label={t`Getting started`}>
        <p>
          <strong>{t`Getting started`}</strong> · {progress}: {nextStepSentence(nextStep(inputs))}
        </p>
        <button
          type="button"
          className="link-action"
          onClick={() => choose({ ...preference, guideHidden: false })}
        >
          {t`Show the guide`}
        </button>
      </aside>
    );
  }
  return (
    <section className="getting-started" aria-labelledby="getting-started-title">
      <div className="getting-started-head">
        <h2 id="getting-started-title">{t`Getting started`}</h2>
        <span className="meta-chip">{progress}</span>
        <button
          type="button"
          className="link-action"
          onClick={() => choose({ ...preference, guideHidden: true })}
        >
          {t`Hide the guide`}
        </button>
      </div>
      <ol className="getting-started-steps">
        {view.steps.map((step) => {
          const text = stepText(step.key);
          const isCurrent = step === view.current;
          const action = isCurrent ? stepAction(step, actions) : undefined;
          // Under the application step still open, so no other application goes unmentioned.
          const namesOthers =
            view.others.length > 0 &&
            step.key === (view.current.key === "download" ? "download" : "review");
          return (
            <li
              key={step.key}
              className={`getting-started-step${step.done ? " is-done" : ""}${isCurrent ? " is-current" : ""}`}
              aria-current={isCurrent ? "step" : undefined}
            >
              <span className="getting-started-mark" aria-hidden="true">
                {step.done ? "✓" : ""}
              </span>
              <div className="getting-started-text">
                <strong>{text.title}</strong>
                {step.done ? (
                  <span className="sr-only"> ({t`done`})</span>
                ) : (
                  <p>{stepDetail(step)}</p>
                )}
                {namesOthers ? (
                  <p className="getting-started-others">
                    {othersLine(view.others)}{" "}
                    {actions.onShowNeedsYou !== undefined &&
                    view.others.some(({ application }) => applicationNeedsYou(application)) ? (
                      <button
                        type="button"
                        className="link-action"
                        onClick={actions.onShowNeedsYou}
                      >
                        {t`Show the ones that need you`}
                      </button>
                    ) : null}
                  </p>
                ) : null}
              </div>
              {action === undefined ? null : (
                <button type="button" className="button button-primary" onClick={action}>
                  {text.action}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
