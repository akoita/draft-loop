import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { majorProjectEntries } from "@draft-loop/schemas/cv-selection";

import {
  jobsOf,
  listsToolsOnly,
  type SelectionCandidate,
  sameAccomplishment,
} from "./cv-selection-distinct.js";
import { ledgerEntryText } from "./ledger-requirement-match.js";
import type { RoleFrameEntry } from "./role-frame.js";

/*
 * Which weak matches earn a job's or a project's places. An entry that only partly answers a
 * requirement says little about the job, yet it took the place of a stronger accomplishment beside
 * it that answers none, so a writer who follows the selection never saw the candidate's best work.
 * Entries that support a requirement keep their places. The rest of a job's or a main project's
 * places go to the entries that say the most: what the candidate led or owned, with an outcome,
 * in detail (#4080). No model call.
 */

export const entryWorthReason = "Says the most among the other entries of its job or project.";
export const outweighedReason = "Another entry of the same job or project says more.";

/** Entries a dated job shows, when it has that many distinct ones. */
export const entriesPerJob = 4;
const mainProjects = 4;
/** A main project shows one in five of its entries, up to ten. */
const projectShare = 0.2;
const maximumProjectEntries = 10;

const strengthWorth = { "measured-outcome": 2, "stated-outcome": 1, "activity-only": 0 } as const;
/** An entry this long or longer says enough for a full line. */
const detailedEntryCharacters = 400;
const answerWorth = 0.3;
const mostAnswersCounted = 3;

const kept = (item: SelectionCandidate) => item.tier !== "cut";
const supportsRequirement = (item: SelectionCandidate) =>
  item.tier === "must-include" || item.answers.some(({ support }) => support === "supports");

/** How much an entry tells a reader, whatever the job asks for. */
export function entryWorth(
  item: Pick<SelectionCandidate, "answers"> & { readonly entry: AccomplishmentLedgerEntry },
): number {
  const { entry, answers } = item;
  return (
    (entry.part.value === "contributed" ? 0 : 1) +
    strengthWorth[entry.strength] +
    Math.min(1, ledgerEntryText(entry).length / detailedEntryCharacters) +
    Math.min(mostAnswersCounted, answers.length) * answerWorth
  );
}

function share(
  ranked: readonly SelectionCandidate[],
  group: readonly SelectionCandidate[],
  quota: number,
): void {
  const before = group.filter(kept);
  const fixed = before.filter(supportsRequirement);
  const places = Math.max(before.length, quota) - fixed.length;
  if (places <= 0) return;
  const weak = new Set(before.filter((item) => !supportsRequirement(item)));
  // Entries kept elsewhere, and this group's own fixed ones, are never said twice.
  const stated = ranked.filter((item) => kept(item) && !weak.has(item));
  const chosen: SelectionCandidate[] = [];
  const saidAlready = (item: SelectionCandidate) =>
    [...stated, ...chosen].some((other) => sameAccomplishment(other.entry, item.entry));
  const open = group
    .filter((item) => !fixed.includes(item) && !listsToolsOnly(item.entry))
    .sort((left, right) => entryWorth(right) - entryWorth(left));
  for (const item of open) {
    if (chosen.length >= places) break;
    if (!saidAlready(item)) chosen.push(item);
  }
  // A place no distinct entry fills stays with the entry that held it, unless that entry only
  // repeats one now shown (#4108).
  for (const item of weak) {
    if (chosen.length >= places) break;
    if (!chosen.includes(item) && !saidAlready(item)) chosen.push(item);
  }
  for (const item of weak) {
    if (chosen.includes(item)) continue;
    item.tier = "cut";
    item.reason = outweighedReason;
  }
  for (const item of chosen) {
    if (kept(item)) continue;
    item.tier = "should-include";
    item.reason = entryWorthReason;
  }
}

/** Gives each dated job's and main project's remaining places to the entries that say the most. */
export function shareByWorth(
  ranked: readonly SelectionCandidate[],
  roles: readonly RoleFrameEntry[],
  listed: ReadonlySet<string>,
): void {
  for (const ids of jobsOf(roles)) {
    share(
      ranked,
      ranked.filter(({ entry }) => ids.includes(entry.subjectId)),
      entriesPerJob,
    );
  }
  const projects = Map.groupBy(
    ranked.filter(({ entry }) => !listed.has(entry.subjectId)),
    ({ entry }) => entry.subjectId,
  );
  const shown = (items: readonly SelectionCandidate[]) => items.filter(kept).length;
  const main = [...projects.values()]
    .filter(
      (items) =>
        items.length >= majorProjectEntries &&
        items.some((item) => kept(item) && supportsRequirement(item)),
    )
    .sort((left, right) => shown(right) - shown(left))
    .slice(0, mainProjects);
  for (const items of main) {
    share(ranked, items, Math.min(maximumProjectEntries, Math.ceil(items.length * projectShare)));
  }
}
