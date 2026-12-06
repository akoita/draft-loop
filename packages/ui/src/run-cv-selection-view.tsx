import { t } from "@lingui/core/macro";
import type { JSX } from "react";

import { DisplayFold } from "./display-fold.js";
import type {
  CvSelectionViewAbsence,
  CvSelectionViewTier,
  RunCvSelectionItemView,
  RunCvSelectionView,
} from "./run-cv-selection.js";

/*
 * The CV selection in Run details (#3546): what the run kept from the accomplishment list before
 * drafting, tier by tier, with the left-out entries folded away. A run without the selection step
 * shows nothing; a run that could not select says why in one line.
 */

/** Why a run has no selection, in the person's words. */
export function cvSelectionAbsenceText(reason: CvSelectionViewAbsence): string {
  switch (reason) {
    case "no-profile":
      return t`This run did not use a reviewed career profile, so nothing was selected from your accomplishments.`;
    case "no-requirements":
      return t`The job has no requirements to select accomplishments for.`;
    case "no-ledger":
      return t`Your career profile has no accomplishment list yet. Build it on the Career profile screen.`;
    case "stale-ledger":
      return t`Your accomplishment list belongs to an older version of your profile. Rebuild it on the Career profile screen.`;
    case "storage-unavailable":
      return t`Accomplishment lists cannot be read here.`;
    case "failed":
      return t`Selecting accomplishments failed. The run went on without a selection.`;
  }
}

/** The reasons the selection rule writes, translated for display. */
export function cvSelectionReasonText(reason: string): string {
  const ungraded = " (matched by retrieval; grading was unavailable)";
  const notGraded = reason.endsWith(ungraded);
  const base = notGraded ? reason.slice(0, -ungraded.length) : reason;
  const known: Record<string, string> = {
    "Supports a critical or high requirement.": t`Supports a critical or high requirement.`,
    "Supports a requirement with a measured outcome.": t`Supports a requirement with a measured outcome.`,
    "Partly supports a critical or high requirement.": t`Partly supports a critical or high requirement.`,
    "Supports a medium or low requirement.": t`Supports a medium or low requirement.`,
    "Shows a measured outcome in a listed role, though no requirement asks for it.": t`Shows a measured outcome in a listed role, though no requirement asks for it.`,
    "Only partly supports a medium or low requirement.": t`Only partly supports a medium or low requirement.`,
    "Answers no requirement of this job.": t`Answers no requirement of this job.`,
  };
  const translated = known[base] ?? base;
  return notGraded
    ? `${translated} ${t`Matched by retrieval only: grading was unavailable.`}`
    : translated;
}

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
