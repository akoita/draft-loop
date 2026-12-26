import { plural, t } from "@lingui/core/macro";
import type { JSX } from "react";
import {
  type ExplainedFindingDecision,
  type FindingDecisionContext,
  findingDecisionEffects,
} from "./finding-decision-help.js";
import { isUnresolvedFinding, type ReviewFinding } from "./model.js";

type DecidedFinding = Pick<ReviewFinding, "severity" | "decision" | "returned">;

/** A decision in the past tense: what the button of the recorded one says. */
export const recordedDecisionLabels = (): Readonly<Record<ExplainedFindingDecision, string>> => ({
  accepted: t({ context: "finding decision", message: "Accepted" }),
  rejected: t({ context: "finding decision", message: "Rejected" }),
  deferred: t({ context: "finding decision", message: "Deferred" }),
  overridden: t({ context: "finding decision", message: "Overridden" }),
});

/** The override reason offered once the person has changed the draft themselves. */
export const SELF_CORRECTED_REASON = () => t`I corrected this in the CV myself`;

/** The status under a finding that waits for a revision, or came back from one; else null. */
export function waitingFindingStatus(finding: DecidedFinding): string | null {
  if (finding.severity === "error" && finding.decision === "accepted")
    return t`Accepted · waiting for a revision`;
  if (finding.returned === true && finding.decision === "pending")
    return t`Not fixed by the last revision`;
  return null;
}

/** The blocking findings, other than this one, that no decision has settled or accepted. */
export function otherUndecidedBlocking(
  findings: readonly ReviewFinding[],
  findingId: string,
): number {
  return findings.filter(
    (finding) =>
      finding.id !== findingId &&
      finding.severity === "error" &&
      finding.decision !== "accepted" &&
      isUnresolvedFinding(finding),
  ).length;
}

/** What a finding the last revision left unfixed asks of the person now. */
export function returnedFindingChoices({ revisionAvailable }: FindingDecisionContext): string {
  return revisionAvailable
    ? t`Accept it for one more try, or correct the CV yourself and choose Override. If the finding is wrong, choose Reject.`
    : t`No revision is left. Correct the CV yourself and choose Override, or choose Reject if the finding is wrong.`;
}

/** What happens next with a recorded decision. */
export function recordedDecisionNext(
  finding: DecidedFinding,
  context: FindingDecisionContext,
  undecidedBlocking: number,
): string | null {
  switch (finding.decision) {
    case "pending":
      return null;
    case "accepted":
      if (!context.revisionAvailable) return findingDecisionEffects(finding, context).accepted;
      if (finding.severity !== "error")
        return t`It is fixed if you request a revision. It does not block approval.`;
      return undecidedBlocking === 0
        ? t`Nothing changes in your CV until you request a revision. The finding stays here and blocks approval until a revision fixes it.`
        : plural(undecidedBlocking, {
            one: "Decide the other blocking finding, then request a revision. This one stays here and blocks approval until a revision fixes it.",
            other:
              "Decide the # other blocking findings, then request a revision. This one stays here and blocks approval until a revision fixes it.",
          });
    case "deferred":
      return finding.severity === "error"
        ? t`It still blocks approval until you choose another decision.`
        : t`It does not block approval.`;
    case "rejected":
    case "overridden":
      return t`It does not block approval.`;
  }
}

/** One decision control; the recorded one says so and records nothing again. */
export function FindingDecisionButton({
  decision,
  label,
  recorded,
  className,
  recordedClassName,
  disabled,
  describedBy,
  title,
  onChoose,
  onFocus,
  onBlur,
}: {
  readonly decision: ExplainedFindingDecision;
  readonly label: string;
  readonly recorded: boolean;
  readonly className: string;
  readonly recordedClassName: string;
  readonly disabled: boolean;
  readonly describedBy?: string;
  readonly title?: string;
  readonly onChoose: () => void;
  readonly onFocus?: () => void;
  readonly onBlur?: () => void;
}): JSX.Element {
  // Choosing Override again opens its reason, so it stays an action once recorded. The others keep
  // the focus a native disabled button would drop.
  const settled = recorded && decision !== "overridden";
  return (
    <button
      className={recorded ? recordedClassName : className}
      type="button"
      aria-describedby={describedBy}
      aria-disabled={settled ? true : undefined}
      disabled={disabled}
      title={title}
      onClick={settled ? undefined : onChoose}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      {recorded ? (
        <>
          <span aria-hidden="true">✓ </span>
          {recordedDecisionLabels()[decision]}
        </>
      ) : (
        label
      )}
    </button>
  );
}

/**
 * Where an open finding stands, above its decisions: that a revision left it unfixed, or that a
 * decision is saved, what happens next and how to change it. Nothing for a new, undecided finding.
 */
export function FindingDecisionState({
  finding,
  context,
  undecidedBlocking,
  onRequestRevision,
}: {
  readonly finding: DecidedFinding;
  readonly context: FindingDecisionContext;
  readonly undecidedBlocking: number;
  /** Requests the revision; null while the run cannot take one now. */
  readonly onRequestRevision: (() => void) | null;
}): JSX.Element | null {
  const next = recordedDecisionNext(finding, context, undecidedBlocking);
  const returned = finding.returned === true;
  if (next === null && !returned) return null;
  return (
    <div className="finding-decision-state">
      {returned ? (
        <p>
          <strong>{t`The last revision did not fix this.`}</strong>{" "}
          {next === null ? returnedFindingChoices(context) : null}
        </p>
      ) : null}
      {next === null ? null : (
        <p>
          <strong>{t`Your decision is saved.`}</strong> {next}{" "}
          {finding.decision === "overridden"
            ? t`To change your mind, choose another decision, or Overridden to edit your reason.`
            : t`To change your mind, choose another decision.`}
        </p>
      )}
      {finding.severity === "error" &&
      finding.decision === "accepted" &&
      context.revisionAvailable &&
      undecidedBlocking === 0 &&
      onRequestRevision !== null ? (
        <button className="button button-primary" type="button" onClick={onRequestRevision}>
          {t`Request revision`}
        </button>
      ) : null}
    </div>
  );
}
