import { t } from "@lingui/core/macro";
import type { JSX } from "react";

import { DisplayFold } from "./display-fold.js";
import {
  type CvSelectionViewTier,
  cvSelectionAbsenceText,
  cvSelectionReasonText,
  type RunCvSelectionItemView,
  type RunCvSelectionView,
} from "./run-cv-selection.js";

/*
 * The CV selection in Run details (#3546): what the run kept from the accomplishment list before
 * drafting, tier by tier, with the left-out entries folded away. A run without the selection step
 * shows nothing; a run that could not select says why in one line.
 */

function SelectionItem({ item }: { readonly item: RunCvSelectionItemView }): JSX.Element {
  const answers = [
    ...item.supports,
    ...item.partlySupports.map((requirement) => t`${requirement} (in part)`),
  ];
  return (
    <li>
      <strong>
        {item.action === "" ? t`An accomplishment no longer in its list` : item.action}
      </strong>
      {item.role === "" ? null : <span className="cv-selection-role"> · {item.role}</span>}
      {answers.length === 0 ? null : (
        <span className="cv-selection-answers"> · {t`Answers: ${answers.join("; ")}`}</span>
      )}
      <span className="cv-selection-reason"> · {cvSelectionReasonText(item.reason)}</span>
    </li>
  );
}

function tierLabel(tier: CvSelectionViewTier, count: number): string {
  if (tier === "must-include") return t`Must include (${count})`;
  if (tier === "should-include") return t`Should include (${count})`;
  return t`Left out (${count})`;
}

export function RunCvSelectionFact({
  selection,
}: {
  readonly selection: RunCvSelectionView | null | undefined;
}): JSX.Element | null {
  if (selection === undefined || selection === null) return null;
  if (selection.status === "none") {
    return (
      <div className="trust-fact cv-selection-fact">
        <span className="label">{t`Accomplishments selected`}</span>
        <span>{cvSelectionAbsenceText(selection.reason)}</span>
      </div>
    );
  }
  const of = (tier: CvSelectionViewTier) => selection.items.filter((item) => item.tier === tier);
  const kept = (["must-include", "should-include"] as const).filter((tier) => of(tier).length > 0);
  const cut = of("cut");
  return (
    <div className="trust-fact cv-selection-fact">
      <span className="label">{t`Accomplishments selected`}</span>
      <span>{t`Chosen from your accomplishment list before drafting, for this job's requirements.`}</span>
      {kept.map((tier) => (
        <div key={tier} className="cv-selection-tier">
          <span className="label">{tierLabel(tier, of(tier).length)}</span>
          <ul>
            {of(tier).map((item) => (
              <SelectionItem key={item.entryId} item={item} />
            ))}
          </ul>
        </div>
      ))}
      {selection.unanswered.length > 0 && (
        <div className="cv-selection-unanswered">
          <span className="label">{t`Requirements no accomplishment answers`}</span>
          <ul>
            {selection.unanswered.map((requirement) => (
              <li key={requirement}>{requirement}</li>
            ))}
          </ul>
        </div>
      )}
      {cut.length > 0 && (
        <DisplayFold className="cv-selection-cut">
          <summary>{tierLabel("cut", cut.length)}</summary>
          <ul>
            {cut.map((item) => (
              <SelectionItem key={item.entryId} item={item} />
            ))}
          </ul>
        </DisplayFold>
      )}
    </div>
  );
}
