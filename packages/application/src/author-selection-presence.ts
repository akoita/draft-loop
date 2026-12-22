import type { AgentExecution } from "@draft-loop/orchestrator";
import {
  thinDraftCode,
  thinDraftKeptShare,
  thinDraftMinimumRejectedBlocks,
} from "./author-thin-retry.js";
import type { MustIncludeEntry } from "./cv-selection-author-input.js";
import {
  carriedWordShare,
  entriesCarriedByDraft,
  significantWords,
} from "./cv-selection-presence.js";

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
  /** Why the app could not add an entry itself, as a sentence by entry id (#3915). */
  whyNotAdded: ReadonlyMap<string, string> = new Map(),
): readonly OutputFinding[] {
  if (mustInclude.length === 0) return [];
  const carried = entriesCarriedByDraft(mustInclude, draft);
  return mustInclude
    .filter(({ id }) => !carried.has(id))
    .map(({ id, action }) => ({
      code: missingSelectionEntryCode,
      category: "coverage",
      severity: "error",
      message: `The draft leaves out an accomplishment selected as must-include for this job: "${action.value}". Add it to its role, written from the evidence that states it.${whyNotAdded.has(id) ? ` ${whyNotAdded.get(id)}` : ""}`,
    }));
}

export const lostSelectionEntryCode = "selection-entry-lost";

/**
 * A revision keeps every kept selection entry the version it revises carried (#3582). An entry the
 * previous draft carried and this one does not is a blocking finding naming it in the ledger's
 * words, unless it is a must-include entry already reported missing. No model call.
 */
export function lostSelectionEntryFindings(
  kept: readonly MustIncludeEntry[],
  previous: Parameters<typeof entriesCarriedByDraft>[1] | null,
  draft: Parameters<typeof entriesCarriedByDraft>[1],
  reportedMissing: ReadonlySet<string> = new Set(),
): readonly OutputFinding[] {
  if (previous === null || kept.length === 0) return [];
  const before = entriesCarriedByDraft(kept, previous);
  if (before.size === 0) return [];
  const now = entriesCarriedByDraft(kept, draft);
  return kept
    .filter(({ id }) => before.has(id) && !now.has(id) && !reportedMissing.has(id))
    .map(({ action }) => ({
      code: lostSelectionEntryCode,
      category: "coverage",
      severity: "error",
      message: `This revision lost an accomplishment the previous version carried: "${action.value}". Put it back in its role, written from the evidence that states it.`,
    }));
}

/**
 * Groups kept entries that say the same accomplishment (#3835): two entries whose action words
 * overlap by the carried share, in either direction, count once. A selection often holds the same
 * work filed under two roles or two sources, and a draft states it once.
 */
function equivalentEntryGroups(kept: readonly MustIncludeEntry[]): string[][] {
  const groups: { ids: string[]; words: Set<string>[] }[] = [];
  for (const { id, action } of kept) {
    const words = new Set(significantWords(action.value));
    const same = groups.find(({ words: members }) =>
      members.some((member) => {
        const smaller = Math.min(words.size, member.size);
        if (smaller === 0) return false;
        const shared = [...words].filter((word) => member.has(word)).length;
        return shared / smaller >= carriedWordShare;
      }),
    );
    if (same === undefined) groups.push({ ids: [id], words: [words] });
    else {
      same.ids.push(id);
      same.words.push(words);
    }
  }
  return groups.map(({ ids }) => ids);
}

/**
 * The thin-draft finding against the selection's size (#3573): a draft carrying fewer than half
 * of the selection's kept accomplishments, when it kept enough for the comparison to mean
 * anything. Entries that say the same accomplishment count once, carried when the draft states any
 * of them, and a draft already over its page target is never thin: it has to lose lines, not gain
 * them (#3835). Counts only.
 */
export function thinSelectionDraftFindings(
  kept: readonly MustIncludeEntry[],
  draft: Parameters<typeof entriesCarriedByDraft>[1],
  overPageTarget = false,
  /** Entries the draft states in words that cannot be matched to theirs (#4000). */
  stated: ReadonlySet<string> = new Set(),
): readonly OutputFinding[] {
  if (overPageTarget) return [];
  const groups = equivalentEntryGroups(kept);
  if (groups.length < thinDraftMinimumRejectedBlocks) return [];
  const carriedIds = entriesCarriedByDraft(kept, draft);
  const carried = groups.filter((ids) =>
    ids.some((id) => carriedIds.has(id) || stated.has(id)),
  ).length;
  if (carried >= groups.length * thinDraftKeptShare) return [];
  return [
    {
      code: thinDraftCode,
      category: "coverage",
      severity: "error",
      message: `This draft carries ${carried} of the ${groups.length} accomplishments selected for this job. Request a revision so it covers them again.`,
    },
  ];
}

/** Keeps the first thin-draft finding when both comparisons raise one. */
export function withOneThinDraft(findings: readonly OutputFinding[]): OutputFinding[] {
  let seen = false;
  return findings.filter((finding) => {
    if (finding.code !== thinDraftCode) return true;
    if (seen) return false;
    seen = true;
    return true;
  });
}
