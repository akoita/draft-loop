import type { DraftArtifact } from "@draft-loop/schemas";

import type { ReadinessFinding } from "./index.js";

/*
 * The accuracy score counts each wrong claim once, whoever reported it (#4164): a deterministic
 * check, the critic, or a disputed status on the claim. An error that names no claim counts by
 * what it says, so two different errors of one section stay two.
 */

const factualErrorPenalty = 0.35;
const disputedClaimPenalty = 0.25;

export interface AccuracyScore {
  readonly score: number;
  readonly rationale: string;
}

function counted(value: number, noun: string): string {
  return `${value} ${noun}${value === 1 ? "" : "s"}`;
}

/** What one error is about: its claim, or its own place and words when it names none. */
function subjectOf(finding: ReadinessFinding): string {
  if (finding.claimId !== undefined) return `claim|${finding.claimId}`;
  return ["finding", finding.code, finding.sectionId ?? "", finding.message.trim()].join("|");
}

/** Accuracy over unresolved findings; the caller leaves out what the candidate settled. */
export function accuracyScore(
  artifact: Pick<DraftArtifact, "claims">,
  findings: readonly ReadinessFinding[],
): AccuracyScore {
  if (!artifact.claims.some(({ substantive }) => substantive)) {
    return { score: 0, rationale: "no substantive claims to check" };
  }
  const wrong = new Set(
    findings
      .filter(({ category, severity }) => category === "factuality" && severity === "error")
      .map(subjectOf),
  );
  const disputed = artifact.claims.filter(
    ({ id, status }) => status === "disputed" && !wrong.has(`claim|${id}`),
  ).length;
  const penalty = wrong.size * factualErrorPenalty + disputed * disputedClaimPenalty;
  const parts = [
    ...(wrong.size === 0 ? [] : [counted(wrong.size, "unresolved factual error")]),
    ...(disputed === 0 ? [] : [counted(disputed, "disputed claim")]),
  ];
  return {
    score: Math.max(0, Number((1 - penalty).toFixed(6))),
    rationale: parts.length === 0 ? "no unresolved factual errors" : parts.join(" and "),
  };
}
