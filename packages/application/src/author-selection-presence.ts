import type { AgentExecution } from "@draft-loop/orchestrator";

import type { MustIncludeEntry } from "./cv-selection-author-input.js";
import { entriesCarriedByDraft } from "./cv-selection-presence.js";

type OutputFinding = NonNullable<AgentExecution<unknown>["outputFindings"]>[number];

/*
 * Every must-include entry of the run's selection appears in the draft (#3572). After each draft,
 * an entry the draft does not carry (#3571) is a blocking finding, so the automatic revision
 * restores it before the candidate reviews the draft; one still missing then stays blocking. The
 * message names the accomplishment in the ledger's words. No model call.
 */

export const missingSelectionEntryCode = "selection-entry-missing";

export function missingSelectionEntryFindings(
  mustInclude: readonly MustIncludeEntry[],
  draft: Parameters<typeof entriesCarriedByDraft>[1],
): readonly OutputFinding[] {
  if (mustInclude.length === 0) return [];
  const carried = entriesCarriedByDraft(mustInclude, draft);
  return mustInclude
    .filter(({ id }) => !carried.has(id))
    .map(({ action }) => ({
      code: missingSelectionEntryCode,
      category: "coverage",
      severity: "error",
      message: `The draft leaves out an accomplishment selected as must-include for this job: "${action.value}". Add it to its role, written from the evidence that states it.`,
    }));
}
