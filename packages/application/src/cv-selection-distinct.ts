import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import type { CvSelectionItem } from "@draft-loop/schemas/cv-selection";
import { majorProjectEntries } from "@draft-loop/schemas/cv-selection";

import { carriedWordShare, significantWords } from "./cv-selection-presence.js";
import type { RoleFrameEntry } from "./role-frame.js";

/*
 * Which accomplishments deserve the shortlist's places, beyond answering the job (#4020). A
 * ledger often holds one accomplishment in several wordings, filed under several subjects; a
 * role the job never mentions still has to show its strongest work; and a list of tools says
 * less than an achievement. No model call: words, dates and the ledger's own proof strength.
 */

/** The part of a ranked entry these rules read and set. */
export interface SelectionCandidate {
  readonly entry: AccomplishmentLedgerEntry;
  readonly answers: readonly CvSelectionItem["answers"][number][];
  score: number;
  tier: CvSelectionItem["tier"];
  reason: string;
}

export const duplicateEntryReason = "Says the same as a stronger entry that was kept.";
export const roleFloorReason = "Among the strongest entries of a listed role.";

export const projectFloorReason = "The strongest measured outcome of a major project.";

const kept = (item: SelectionCandidate) => item.tier !== "cut";
const strengthRank = { "measured-outcome": 0, "stated-outcome": 1, "activity-only": 2 } as const;
const partRank = { owned: 0, led: 0, contributed: 1 } as const;
const tierRank = { "must-include": 0, "should-include": 1, cut: 2 } as const;

/** The strongest first: tier, then score, then proof, then the candidate's part. */
export function strongerFirst(left: SelectionCandidate, right: SelectionCandidate): number {
  return (
    tierRank[left.tier] - tierRank[right.tier] ||
    right.score - left.score ||
    strengthRank[left.entry.strength] - strengthRank[right.entry.strength] ||
    partRank[left.entry.part.value] - partRank[right.entry.part.value]
  );
}

const minimumComparedWords = 3;
/** Two long wordings are one accomplishment when they share this many words and this share. */
const longWordingSharedWords = 8;
const longWordingShare = 0.5;

/** Whether two entries' action words overlap enough to be one accomplishment in two wordings. */
export function sameAccomplishment(
  left: AccomplishmentLedgerEntry,
  right: AccomplishmentLedgerEntry,
): boolean {
  const words = significantWords(left.action.value);
  const others = new Set(significantWords(right.action.value));
  const smaller = Math.min(words.length, others.size);
  if (smaller < minimumComparedWords) return left.action.value === right.action.value;
  const shared = words.filter((word) => others.has(word)).length;
  return (
    shared / smaller >= carriedWordShare ||
    (shared >= longWordingSharedWords && shared / smaller >= longWordingShare)
  );
}

const minimumListedTools = 4;
const maximumToolWords = 4;

/** An entry with no stated outcome whose action is mostly a list of short names. */
export function listsToolsOnly(entry: AccomplishmentLedgerEntry): boolean {
  if (entry.strength !== "activity-only") return false;
  const listed = entry.action.value
    .split(",")
    .slice(1)
    .filter((part) => part.trim().split(/\s+/u).length <= maximumToolWords);
  return listed.length >= minimumListedTools;
}

/** A list of tools is never must-include, and ranks below an achievement with the same answers. */
export function demoteToolLists(ranked: readonly SelectionCandidate[]): void {
  for (const item of ranked) {
    if (!kept(item) || !listsToolsOnly(item.entry)) continue;
    item.score /= 2;
    if (item.tier !== "must-include") continue;
    item.tier = "should-include";
    item.reason = "Lists the tools a requirement asks for, without an achievement.";
  }
}

/** One place per accomplishment: of entries that say the same, the strongest stays. */
export function cutDuplicates(ranked: readonly SelectionCandidate[]): void {
  const distinct: SelectionCandidate[] = [];
  for (const item of ranked.filter(kept).sort(strongerFirst)) {
    if (distinct.some((other) => sameAccomplishment(other.entry, item.entry))) {
      item.tier = "cut";
      item.reason = duplicateEntryReason;
    } else distinct.push(item);
  }
}

/** Entries a dated role shows at least, when it has that many distinct ones. */
export const entriesPerRole = 2;

const employerWords = (role: RoleFrameEntry) =>
  new Set(significantWords(`${role.employer ?? ""} ${role.role ?? ""}`));

/** Dated roles grouped by job: a profile may hold one job as several subjects. */
export function jobsOf(roles: readonly RoleFrameEntry[]): readonly (readonly string[])[] {
  const jobs: { years: string; words: Set<string>; ids: string[] }[] = [];
  for (const role of roles) {
    if (role.range === undefined) continue;
    const { start, end } = role.range;
    const years = `${start.year}-${end === "ongoing" ? end : end.year}`;
    const words = employerWords(role);
    const same = jobs.find(
      (job) => job.years === years && [...words].some((word) => job.words.has(word)),
    );
    if (same === undefined) jobs.push({ years, words, ids: [role.subjectId] });
    else {
      same.ids.push(role.subjectId);
      for (const word of words) same.words.add(word);
    }
  }
  return jobs.map(({ ids }) => ids);
}

/** Every dated job shows its strongest distinct entries, answered ones first. */
export function keepRoleFloor(
  ranked: readonly SelectionCandidate[],
  roles: readonly RoleFrameEntry[],
): void {
  for (const ids of jobsOf(roles)) {
    const inJob = ranked.filter(({ entry }) => ids.includes(entry.subjectId));
    let shown = inJob.filter(kept).length;
    const rest = inJob
      .filter((item) => !kept(item) && !listsToolsOnly(item.entry))
      .sort(
        (left, right) =>
          Number(right.answers.length > 0) - Number(left.answers.length > 0) ||
          strongerFirst(left, right),
      );
    for (const item of rest) {
      if (shown >= entriesPerRole) break;
      if (ranked.some((other) => kept(other) && sameAccomplishment(other.entry, item.entry)))
        continue;
      item.tier = "should-include";
      item.reason = roleFloorReason;
      shown += 1;
    }
  }
}

/**
 * A major project outside the listed roles shows its strongest measured outcome, even when the
 * job names no requirement for it: a number is the proof a reader remembers.
 */
export function keepProjectOutcomes(
  ranked: readonly SelectionCandidate[],
  listed: ReadonlySet<string>,
): void {
  const projects = new Map<string, SelectionCandidate[]>();
  for (const item of ranked) {
    const { subjectId } = item.entry;
    if (listed.has(subjectId)) continue;
    projects.set(subjectId, [...(projects.get(subjectId) ?? []), item]);
  }
  for (const inProject of projects.values()) {
    if (inProject.length < majorProjectEntries) continue;
    const measured = inProject.filter(({ entry }) => entry.strength === "measured-outcome");
    if (measured.some(kept)) continue;
    const best = measured
      .sort(strongerFirst)
      .find(
        (item) =>
          !ranked.some((other) => kept(other) && sameAccomplishment(other.entry, item.entry)),
      );
    if (best === undefined) continue;
    best.tier = "should-include";
    best.reason = projectFloorReason;
  }
}
