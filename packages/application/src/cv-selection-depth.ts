import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { majorProjectEntries } from "@draft-loop/schemas/cv-selection";

import {
  listsToolsOnly,
  type SelectionCandidate,
  sameAccomplishment,
  strongerFirst,
} from "./cv-selection-distinct.js";
import { significantWords } from "./cv-selection-presence.js";
import type { RoleFrameEntry } from "./role-frame.js";

/*
 * What a reader learns from the work that fits the job best (#4056). A requirement names a need,
 * not every accomplishment that proves it, so a rule that keeps only answers leaves the
 * candidate's main projects thin. The projects that answer the job best therefore show their
 * strongest entries too, and an entry that only says a job was held gives its place up.
 */

export const projectDepthReason = "Among the strongest entries of a project that fits this job.";
export const positionOnlyReason = "Only says that a job was held.";

const mainProjects = 2;
/** A main project shows one in five of its entries, up to ten. */
const projectDepthShare = 0.2;
const maximumProjectDepth = 10;

const kept = (item: SelectionCandidate) => item.tier !== "cut";

/**
 * The projects that answer the job best show their strongest distinct entries, those that answer
 * a requirement first. Only a project with a must-include entry counts as fitting the job.
 */
export function keepProjectDepth(
  ranked: readonly SelectionCandidate[],
  listed: ReadonlySet<string>,
): void {
  const projects = new Map<string, SelectionCandidate[]>();
  for (const item of ranked) {
    const { subjectId } = item.entry;
    if (listed.has(subjectId)) continue;
    projects.set(subjectId, [...(projects.get(subjectId) ?? []), item]);
  }
  const fit = (items: readonly SelectionCandidate[]) =>
    items.filter(kept).reduce((sum, { score }) => sum + score, 0);
  const main = [...projects.values()]
    .filter(
      (items) =>
        items.length >= majorProjectEntries && items.some(({ tier }) => tier === "must-include"),
    )
    .sort((left, right) => fit(right) - fit(left))
    .slice(0, mainProjects);
  for (const items of main) {
    const depth = Math.min(maximumProjectDepth, Math.ceil(items.length * projectDepthShare));
    let shown = items.filter(kept).length;
    const rest = items
      .filter((item) => !kept(item) && !listsToolsOnly(item.entry))
      .sort(
        (left, right) =>
          Number(right.answers.length > 0) - Number(left.answers.length > 0) ||
          strongerFirst(left, right),
      );
    for (const item of rest) {
      if (shown >= depth) break;
      if (ranked.some((other) => kept(other) && sameAccomplishment(other.entry, item.entry)))
        continue;
      item.tier = "should-include";
      item.reason = projectDepthReason;
      shown += 1;
    }
  }
}

/** How an entry about holding a job reads, in English or French: a state, not something done. */
const holdsPosition =
  /^(?:worked|served|employed|was|held|travaille|employe|occupe)\b|\b(?:role|title|position)\b.*\bheld\b/u;
const positionWords = new Set(
  "worked served employed held role title position period part assignment years during travaille employe occupe poste titre periode mission".split(
    " ",
  ),
);
/** Words beyond the jobs' own names and dates that an entry needs to say something was done. */
const minimumOwnWords = 2;

/** An entry with no outcome that says no more than the profile's job titles and dates do. */
export function namesPositionOnly(
  entry: AccomplishmentLedgerEntry,
  roles: readonly RoleFrameEntry[],
): boolean {
  if (entry.strength !== "activity-only") return false;
  const words = significantWords(entry.action.value);
  if (
    !holdsPosition.test(entry.action.value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase())
  )
    return false;
  const stated = new Set(
    roles.flatMap(({ role, employer, dates }) =>
      significantWords(`${role ?? ""} ${employer ?? ""} ${dates ?? ""}`),
    ),
  );
  return (
    words.filter((word) => !stated.has(word) && !positionWords.has(word)).length < minimumOwnWords
  );
}

/** Takes the entries that only name a job out of the ranking, before any place is given. */
export function withoutPositionsOnly<Item extends SelectionCandidate>(
  ranked: readonly Item[],
  roles: readonly RoleFrameEntry[],
): readonly Item[] {
  return ranked.filter((item) => {
    if (!namesPositionOnly(item.entry, roles)) return true;
    item.tier = "cut";
    item.reason = positionOnlyReason;
    return false;
  });
}
