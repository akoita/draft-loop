import { t } from "@lingui/core/macro";
import type { ReactNode } from "react";

import { Chip } from "./home.js";
import type { HomeStatusPresentation } from "./home-model.js";

/** One half of the Your career line: the documents, or the profile built from them. */
export interface CareerPanelStep {
  readonly id: string;
  readonly title: string;
  readonly presentation: Pick<HomeStatusPresentation, "chip" | "tone">;
  /** One short line under the title, such as how many documents there are. */
  readonly summary: string;
  /** What waits for the person or runs now; nothing when all is well. */
  readonly children?: ReactNode;
  readonly action: ReactNode;
}

function Step({ step }: { readonly step: CareerPanelStep }) {
  return (
    <section className="career-panel-step" aria-labelledby={step.id}>
      <div className="career-panel-line">
        <h3 id={step.id} className="career-panel-step-title">
          {step.title}
        </h3>
        <Chip tone={step.presentation.tone}>{step.presentation.chip}</Chip>
        <div className="career-panel-action">{step.action}</div>
      </div>
      <p className="career-panel-summary">{step.summary}</p>
      {step.children}
    </section>
  );
}

/** Home's career line: the state of the documents and of the profile, each with its one action. */
export function CareerPanel({
  evidence,
  profile,
}: {
  readonly evidence: CareerPanelStep;
  readonly profile: CareerPanelStep;
}) {
  return (
    <section className="panel career-panel" aria-labelledby="home-career-title">
      <h2 id="home-career-title" className="sr-only">{t`Your career`}</h2>
      <Step step={evidence} />
      <Step step={profile} />
    </section>
  );
}
