import type { RevisionRequirementCoverage } from "@draft-loop/orchestrator";
import type { ApplicationPlan } from "@draft-loop/schemas/application-plan";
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
    | readonly (Pick<RevisionRequirementCoverage, "verdict"> &
        Partial<Pick<RevisionRequirementCoverage, "requirementId">>)[]
    | undefined;
  /** The run's plan: a requirement only its gap themes hold is one no rewrite can cover (#4005). */
  readonly applicationPlan?: Pick<ApplicationPlan, "themes"> | undefined;
  /** The draft as reviewed, the app's own lines included. */
  readonly currentArtifact: {
    readonly sections: readonly { readonly blocks: readonly unknown[] }[];
  };
}): boolean {
  if (
    input.findings.some(({ code, severity }) => severity === "error" && wholeDraftCodes.has(code))
  ) {
    return true;
  }
  const themes = input.applicationPlan?.themes ?? [];
  const provable = new Set(
    themes.filter(({ gap }) => !gap).flatMap(({ requirementIds }) => requirementIds),
  );
  const gaps = new Set(
    themes
      .filter(({ gap }) => gap)
      .flatMap(({ requirementIds }) => requirementIds)
      .filter((id) => !provable.has(id)),
  );
  const judged = (input.requirementCoverage ?? []).filter(
    ({ verdict, requirementId }) => verdict === "covered" || !gaps.has(requirementId ?? ""),
  );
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
