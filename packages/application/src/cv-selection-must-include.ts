import type { RequirementPriority } from "@draft-loop/domain";

import { type SelectionCandidate, strongerFirst } from "./cv-selection-distinct.js";

/*
 * How many entries a CV must keep (#4102). A must-include entry is never trimmed and its absence
 * from the draft stops the review, so the tier only helps while it is short. Checking the whole
 * list finds more entries that support a requirement than two pages can hold: the strongest one
 * for each critical or high requirement comes first, then the strongest of the rest. The others
 * stay in the running as should-include.
 */

export const maximumMustInclude = 14;
export const beyondMustIncludeReason =
  "Supports a requirement, after the stronger entries the CV must keep.";

const highPriorities: ReadonlySet<RequirementPriority> = new Set(["critical", "high"]);

export function limitMustInclude(
  ranked: readonly SelectionCandidate[],
  priorityOf: ReadonlyMap<string, RequirementPriority>,
): void {
  const must = ranked.filter(({ tier }) => tier === "must-include").sort(strongerFirst);
  if (must.length <= maximumMustInclude) return;
  const covered = new Set<string>();
  const first = must.filter(({ answers }) => {
    const added = answers.filter(
      ({ requirementId, support }) =>
        support === "supports" &&
        highPriorities.has(priorityOf.get(requirementId) ?? "low") &&
        !covered.has(requirementId),
    );
    for (const { requirementId } of added) covered.add(requirementId);
    return added.length > 0;
  });
  const kept = new Set([...new Set([...first, ...must])].slice(0, maximumMustInclude));
  for (const item of must) {
    if (kept.has(item)) continue;
    item.tier = "should-include";
    item.reason = beyondMustIncludeReason;
  }
}
