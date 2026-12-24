import { t } from "@lingui/core/macro";

import type { ApplicationSummaryView } from "./application-contract.js";
import { applicationStageAction, type NextStep } from "./next-step.js";

export interface NextStepCardProps {
  readonly step: NextStep;
  readonly onManageEvidence: () => void;
  readonly onManageProfile: () => void;
  /** Absent when the host cannot create applications; the card then shows no button. */
  readonly onNewApplication?: (() => void) | undefined;
  readonly onOpenApplication: (application: ApplicationSummaryView) => void;
  /** Opens the whole Getting started list; absent where the person has chosen against it. */
  readonly onShowSteps?: (() => void) | undefined;
}

interface CardText {
  readonly title: string;
  readonly detail: string;
  readonly action: string;
  readonly onAction: (() => void) | undefined;
}

function cardText(props: NextStepCardProps): CardText {
  const { stage, application } = props.step;
  switch (stage) {
    case "career":
      return {
        title: t`Tell us about your career`,
        detail: t`Add a CV or other documents, or tell your story in a conversation.`,
        action: t`Go to Career evidence`,
        onAction: props.onManageEvidence,
      };
    case "profile":
      return {
        title: t`Check what we found`,
        detail: t`Read the facts taken from your documents, then confirm or fix them.`,
        action: t`Open Career profile`,
        onAction: props.onManageProfile,
      };
    case "job":
      return {
        title: t`Add the job you want`,
        detail: t`Paste the job description or its link.`,
        action: t`New application`,
        onAction: props.onNewApplication,
      };
    case "done":
      return {
        title: t`Ready for your next job`,
        detail: t`Paste the job description or its link.`,
        action: t`New application`,
        onAction: props.onNewApplication,
      };
    default:
      return {
        title: application?.name ?? t`Review your CV`,
        detail: applicationStageAction(stage),
        action: t`Open the application`,
        onAction: application === null ? undefined : () => props.onOpenApplication(application),
      };
  }
}

/** The one thing to do next, at the top of Home, with the page's only filled button. */
export function NextStepCard(props: NextStepCardProps) {
  const { title, detail, action, onAction } = cardText(props);
  return (
    <section className="next-step-card" aria-labelledby="next-step-title">
      <p className="next-step-eyebrow">{t`Next step`}</p>
      <h2 id="next-step-title">{title}</h2>
      <p>{detail}</p>
      <div className="next-step-actions">
        {onAction === undefined ? null : (
          <button type="button" className="button button-primary" onClick={onAction}>
            {action}
          </button>
        )}
        {props.onShowSteps === undefined ? null : (
          <button type="button" className="link-action" onClick={props.onShowSteps}>
            {t`Show me the steps`}
          </button>
        )}
      </div>
    </section>
  );
}
