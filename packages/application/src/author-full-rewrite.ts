import type { RevisionRequirementCoverage } from "@draft-loop/orchestrator";
import type { ValidationIssue } from "@draft-loop/validation";

import { omittedRequiredSectionCode } from "./author-omitted-required-sections.js";
import { thinDraftCode } from "./author-thin-retry.js";
import { omittedAccomplishmentCode } from "./critic-omission.js";

/**
 * Whether a revision should rewrite the whole draft instead of patching it (#3417). A patch edits a
 * few blocks; when the critique shows the draft misses most of what it should hold, a patch changes
 * almost nothing and the same blocking findings return each round. Reads finding codes, verdicts
 * and counts only.
 */

/** At least this many judged requirements before their share decides anything. */
export const fullRewriteMinimumJudged = 3;

/** Findings that say the draft as a whole is too thin to patch. */
const wholeDraftCodes: ReadonlySet<string> = new Set([thinDraftCode, omittedRequiredSectionCode]);

export function revisionNeedsFullRewrite(input: {
  readonly findings: readonly Pick<ValidationIssue, "code" | "severity">[];
  readonly requirementCoverage?:
    | readonly Pick<RevisionRequirementCoverage, "verdict">[]
    | undefined;
  readonly currentArtifact: {
    readonly sections: readonly { readonly blocks: readonly unknown[] }[];
  };
}): boolean {
  if (
    input.findings.some(({ code, severity }) => severity === "error" && wholeDraftCodes.has(code))
  ) {
    return true;
  }
  const judged = input.requirementCoverage ?? [];
  if (judged.length >= fullRewriteMinimumJudged) {
    const uncovered = judged.filter(({ verdict }) => verdict === "uncovered").length;
    if (uncovered * 2 > judged.length) return true;
  }
  const omitted = input.findings.filter(({ code }) => code === omittedAccomplishmentCode).length;
  const blocks = input.currentArtifact.sections.reduce(
    (total, section) => total + section.blocks.length,
    0,
  );
  return omitted >= 3 && omitted * 2 >= blocks;
}
