import type { RequirementPriority } from "@draft-loop/domain";
import type {
  AccomplishmentLedger,
  AccomplishmentLedgerEntry,
} from "@draft-loop/schemas/accomplishment-ledger";
import {
  type CvSelection,
  type CvSelectionItem,
  type CvSelectionRole,
  cvSelectionSchema,
  cvSelectionSchemaVersion,
} from "@draft-loop/schemas/cv-selection";

import { keepProjectDepth, withoutPositionsOnly } from "./cv-selection-depth.js";
import {
  cutDuplicates,
  demoteToolLists,
  keepProjectOutcomes,
  keepRoleFloor,
} from "./cv-selection-distinct.js";
import { limitMustInclude } from "./cv-selection-must-include.js";
import { shareByWorth } from "./cv-selection-worth.js";
import {
  type GradedRequirementEvidenceMap,
  gradingCompleteness,
} from "./requirement-evidence-grade.js";
import type { RoleFrame } from "./role-frame.js";

/*
 * Choosing tiers from graded matches (#3539), as a ranked shortlist. The rule is deterministic, so
 * a selection can be explained line by line:
 *
 * - must-include: supports a critical or high requirement, or supports any requirement with a
 *   measured outcome.
 * - should-include: supports a medium or low requirement, partly supports two or more
 *   requirements, partly supports a critical or high one with a measured outcome, or shows a
 *   measured outcome in a listed role.
 * - cut: everything else, with the reason. One partly match alone does not earn a place: it is
 *   kept only when the shortlist has room left, and only on a critical or high requirement. A
 *   partly match on a requirement many entries partly support (years of experience) counts for
 *   little and never keeps an entry.
 *
 * Kept entries are ranked by what they answer and trimmed to the size a two-page CV has room
 * for; a listed role left empty keeps its best matches. Kept entries are listed strongest first.
 * One accomplishment in two wordings takes one place, a list of tools is never must-include, each
 * dated job shows at least two entries and each major project its best number (#4020,
 * cv-selection-distinct.ts). The projects that fit the job best show their strongest entries, and
 * an entry that only names a job held takes no place (#4056, cv-selection-depth.ts). Within a job
 * or a main project, a partly match keeps its place only when no other entry says more
 * (#4080, cv-selection-worth.ts).
 *
 * When grading failed, an entry among a requirement's first three retrieval candidates counts as
 * partly supporting it, and the reason says it was not graded.
 */

export interface SelectionRequirement {
  readonly id: string;
  readonly priority: RequirementPriority;
}

export interface ChooseCvSelectionRequest {
  readonly ledger: Pick<AccomplishmentLedger, "id" | "version" | "entries">;
  readonly usableEntryIds: readonly string[];
  /** Usable entries no checking call answered for; recorded, so a lost fact can be traced (#4102). */
  readonly uncheckedEntryIds?: readonly string[];
  readonly requirements: readonly SelectionRequirement[];
  readonly graded: Pick<GradedRequirementEvidenceMap, "grading" | "entries">;
  readonly roleFrame: RoleFrame;
  readonly createdAt: string;
}

type Support = CvSelectionItem["answers"][number]["support"];

const ungradedCandidates = 3;
const highPriorities: ReadonlySet<RequirementPriority> = new Set(["critical", "high"]);

function answersOf(
  request: ChooseCvSelectionRequest,
): ReadonlyMap<string, { requirementId: string; support: Support }[]> {
  const answers = new Map<string, { requirementId: string; support: Support }[]>();
  const graded = request.graded.grading.status === "graded";
  // A partly graded map keeps every explicit verdict; a pair a failed batch left ungraded falls
  // back to the retrieval rule instead of reading as unsupported (#3779).
  const partial = gradingCompleteness(request.graded) === "partial";
  for (const { requirementId, candidates } of request.graded.entries) {
    candidates.forEach((candidate, index) => {
      const support: Support | undefined =
        graded && !(partial && candidate.grade === undefined)
          ? candidate.grade === "supports"
            ? "supports"
            : candidate.grade === "partly-supports"
              ? "partly-supports"
              : undefined
          : index < ungradedCandidates
            ? "partly-supports"
            : undefined;
      if (support === undefined) return;
      const list = answers.get(candidate.chunkId) ?? [];
      list.push({ requirementId, support });
      answers.set(candidate.chunkId, list);
    });
  }
  return answers;
}

/** Why an entry no checking call answered for is left out: it was never judged (#4102). */
export const uncheckedReason = "Not checked against this job: no answer came back for it.";

/** Entries a two-page CV has room for; lower-ranked kept entries are cut with that reason. */
export const cvSelectionShortlistSize = 30;
/**
 * A requirement is broad when more entries than this partly support it and they are over a quarter
 * of the entries read against it: such a match says little. A requirement many entries were read
 * against, of which a minority partly support it, stays specific (#4016). The whole list is read
 * against each requirement (#4102), so a quarter of it is already a requirement that says little.
 */
const broadPartlyLimit = 8;
const broadPartlyShare = 0.25;
/**
 * An answer counts in full until this many entries give the same one to the requirement, then less
 * and less. Without it, a need nearly every entry meets, such as years of experience, outranks the
 * few entries that meet a specific one (#4105).
 */
const commonAnswerLimit = 8;
const partlyWeight = 0.35;
const roleFloor = 2;
const priorityWeight: Readonly<Record<RequirementPriority, number>> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

type Answer = { requirementId: string; support: Support };

/** How many entries give each answer to each requirement. */
type AnswerCounts = Readonly<Record<Support, ReadonlyMap<string, number>>>;

interface Ranked {
  readonly entry: AccomplishmentLedgerEntry;
  readonly answers: readonly Answer[];
  readonly listedRole: boolean;
  score: number;
  /** One specific partly match on a critical or high requirement: kept only when room is left. */
  readonly spare: boolean;
  tier: CvSelectionItem["tier"];
  reason: string;
}

function rank(
  entry: AccomplishmentLedgerEntry,
  answers: readonly Answer[],
  priorityOf: ReadonlyMap<string, RequirementPriority>,
  answerCounts: AnswerCounts,
  readCount: ReadonlyMap<string, number>,
  listedRole: boolean,
  graded: boolean,
): Ranked {
  const measured = entry.strength === "measured-outcome";
  const priority = (id: string) => priorityOf.get(id) ?? "low";
  const high = (id: string) => highPriorities.has(priority(id));
  const broad = (id: string) => {
    const count = answerCounts["partly-supports"].get(id) ?? 0;
    return count > broadPartlyLimit && count > broadPartlyShare * (readCount.get(id) ?? count);
  };
  const supports = answers.filter((a) => a.support === "supports");
  const partly = answers.filter((a) => a.support === "partly-supports");
  const specificPartly = partly.filter((a) => !broad(a.requirementId));
  const worth = ({ requirementId, support }: Answer) => {
    const count = answerCounts[support].get(requirementId) ?? 1;
    return priorityWeight[priority(requirementId)] * Math.min(1, commonAnswerLimit / count);
  };
  const score =
    supports.reduce((sum, a) => sum + worth(a), 0) +
    partly.reduce((sum, a) => sum + worth(a) * partlyWeight, 0) +
    (measured && listedRole ? 1 : 0);
  const note = graded ? "" : " (matched by retrieval; grading was unavailable)";
  const base = {
    entry,
    answers,
    listedRole,
    score,
    spare: specificPartly.length === 1 && specificPartly.some((a) => high(a.requirementId)),
  };
  if (supports.some((a) => high(a.requirementId))) {
    return {
      ...base,
      tier: "must-include",
      reason: `Supports a critical or high requirement.${note}`,
    };
  }
  if (supports.length > 0 && measured) {
    return {
      ...base,
      tier: "must-include",
      reason: `Supports a requirement with a measured outcome.${note}`,
    };
  }
  if (supports.length > 0) {
    return {
      ...base,
      tier: "should-include",
      reason: `Supports a medium or low requirement.${note}`,
    };
  }
  if (specificPartly.length >= 2) {
    return {
      ...base,
      tier: "should-include",
      reason: `Partly supports ${specificPartly.length} requirements.${note}`,
    };
  }
  if (measured && specificPartly.some((a) => high(a.requirementId))) {
    return {
      ...base,
      tier: "should-include",
      reason: `Partly supports a critical or high requirement with a measured outcome.${note}`,
    };
  }
  if (!graded && specificPartly.some((a) => high(a.requirementId))) {
    // Ungraded, only a requirement's first retrieval candidates count, so one match is kept.
    return {
      ...base,
      tier: "should-include",
      reason: `Partly supports a critical or high requirement.${note}`,
    };
  }
  if (measured && listedRole) {
    return {
      ...base,
      tier: "should-include",
      reason: "Shows a measured outcome in a listed role, though no requirement asks for it.",
    };
  }
  if (specificPartly.length === 1) {
    return { ...base, tier: "cut", reason: `Only partly supports one requirement.${note}` };
  }
  if (partly.length > 0) {
    return {
      ...base,
      tier: "cut",
      reason: `Only partly supports a requirement that many entries partly support.${note}`,
    };
  }
  return { ...base, tier: "cut", reason: "Answers no requirement of this job." };
}

/** Entries kept beside a stronger entry of their project or role, and how many in all (#4017). */
const companionsPerSubject = 2;
const maximumCompanions = 12;
export const cvSelectionCompanionReason =
  "Kept beside a stronger entry of the same project or role, to share its line.";

const kept = (item: Ranked) => item.tier !== "cut";
const byScore = (left: Ranked, right: Ranked) => right.score - left.score;

/** Cuts kept entries ranked below the shortlist's size; a must-include entry is never cut. */
function trimToShortlist(ranked: readonly Ranked[]): ReadonlySet<Ranked> {
  const must = ranked.filter((item) => item.tier === "must-include").length;
  const room = Math.max(0, cvSelectionShortlistSize - must);
  const should = ranked.filter((item) => item.tier === "should-include").sort(byScore);
  const trimmed = new Set(should.slice(room));
  for (const item of trimmed) {
    item.tier = "cut";
    item.reason = `Ranked below the ${cvSelectionShortlistSize} entries a two-page CV has room for.`;
  }
  // Room left over goes to single partly matches on a critical or high requirement, best first.
  const spare = ranked.filter((item) => item.tier === "cut" && item.spare).sort(byScore);
  for (const item of spare.slice(0, Math.max(0, room - should.length))) {
    item.tier = "should-include";
    item.reason = "Partly supports a critical or high requirement; kept because room was left.";
  }
  return trimmed;
}

/**
 * Entries the shortlist had no room for come back beside a kept entry of the same project or
 * role that answers one of the same requirements: several short facts of one project fit on one
 * line, so they cost the page less than a line each (#4017).
 */
function keepCompanions(ranked: readonly Ranked[], trimmed: ReadonlySet<Ranked>): void {
  const leads = ranked.filter(kept);
  const perSubject = new Map<string, number>();
  let total = 0;
  for (const item of [...trimmed].sort(byScore)) {
    if (total >= maximumCompanions) return;
    const held = perSubject.get(item.entry.subjectId) ?? 0;
    if (held >= companionsPerSubject) continue;
    const answered = new Set(item.answers.map((a) => a.requirementId));
    const lead = leads.some(
      (other) =>
        other.entry.subjectId === item.entry.subjectId &&
        other.answers.some((a) => answered.has(a.requirementId)),
    );
    if (!lead) continue;
    item.tier = "should-include";
    item.reason = cvSelectionCompanionReason;
    perSubject.set(item.entry.subjectId, held + 1);
    total += 1;
  }
}

/** A listed role with no kept entry keeps its best matches, so the role is not an empty line. */
function fillEmptyRoles(ranked: readonly Ranked[], listed: ReadonlySet<string>): void {
  for (const subjectId of listed) {
    const inRole = ranked.filter((item) => item.entry.subjectId === subjectId);
    if (inRole.some(kept)) continue;
    const best = inRole
      .filter((item) => item.answers.length > 0)
      .sort(byScore)
      .slice(0, roleFloor);
    for (const item of best) {
      item.tier = "should-include";
      item.reason = "Best match in a listed role that would otherwise show nothing.";
    }
  }
}

export function chooseCvSelection(request: ChooseCvSelectionRequest): CvSelection {
  const usable = new Set(request.usableEntryIds);
  const priorityOf = new Map(request.requirements.map(({ id, priority }) => [id, priority]));
  const answersByEntry = answersOf(request);
  const graded = request.graded.grading.status === "graded";
  const roles: CvSelectionRole[] = request.roleFrame.roles.map((role) => ({
    subjectId: role.subjectId,
    ...(role.role === undefined ? {} : { role: role.role }),
    ...(role.employer === undefined ? {} : { employer: role.employer }),
    ...(role.dates === undefined ? {} : { dates: role.dates }),
    undated: role.range === undefined,
  }));
  const listed = new Set(roles.map(({ subjectId }) => subjectId));
  const usableEntries = request.ledger.entries.filter((entry) => usable.has(entry.id));
  const answersOfEntry = (entry: AccomplishmentLedgerEntry) =>
    (answersByEntry.get(entry.id) ?? []).filter(({ requirementId }) =>
      priorityOf.has(requirementId),
    );
  const answerCounts = {
    supports: new Map<string, number>(),
    "partly-supports": new Map<string, number>(),
  };
  for (const entry of usableEntries) {
    for (const { requirementId, support } of answersOfEntry(entry)) {
      const counts = answerCounts[support];
      counts.set(requirementId, (counts.get(requirementId) ?? 0) + 1);
    }
  }
  const readCount = new Map<string, number>();
  for (const { requirementId, candidates } of request.graded.entries) {
    const read = candidates.filter(({ chunkId }) => usable.has(chunkId)).length;
    readCount.set(requirementId, (readCount.get(requirementId) ?? 0) + read);
  }
  const ranked = usableEntries.map((entry) =>
    rank(
      entry,
      answersOfEntry(entry),
      priorityOf,
      answerCounts,
      readCount,
      listed.has(entry.subjectId),
      graded,
    ),
  );
  // An entry that only says a job was held never competes for a place (#4056).
  const placed = withoutPositionsOnly(ranked, request.roleFrame.roles);
  demoteToolLists(placed);
  cutDuplicates(placed);
  limitMustInclude(placed, priorityOf);
  keepCompanions(placed, trimToShortlist(placed));
  // Entries that came back for the room left may repeat a kept one.
  cutDuplicates(placed);
  keepRoleFloor(placed, request.roleFrame.roles);
  keepProjectOutcomes(placed, listed);
  keepProjectDepth(placed, listed);
  shareByWorth(placed, request.roleFrame.roles, listed);
  fillEmptyRoles(placed, listed);
  // Kept entries come first, strongest first, so "most relevant first" has an order to follow.
  const tierOrder = { "must-include": 0, "should-include": 1, cut: 2 } as const;
  const ordered = [
    ...ranked.filter(kept).sort((l, r) => tierOrder[l.tier] - tierOrder[r.tier] || byScore(l, r)),
    ...ranked.filter((item) => !kept(item)),
  ];
  const unchecked = new Set(request.uncheckedEntryIds);
  const items: CvSelectionItem[] = ordered.map(({ entry, answers, tier, reason }) => ({
    entryId: entry.id,
    subjectId: entry.subjectId,
    tier,
    answers: [...answers],
    reason:
      tier === "cut" && answers.length === 0 && unchecked.has(entry.id) ? uncheckedReason : reason,
  }));
  const answered = new Set(
    items
      .filter(({ tier }) => tier !== "cut")
      .flatMap(({ answers }) => answers.map((a) => a.requirementId)),
  );
  return cvSelectionSchema.parse({
    schemaVersion: cvSelectionSchemaVersion,
    createdAt: request.createdAt,
    ledger: { id: request.ledger.id, version: request.ledger.version },
    roles,
    items,
    unansweredRequirementIds: request.requirements
      .map(({ id }) => id)
      .filter((id) => !answered.has(id)),
    ...(request.uncheckedEntryIds === undefined
      ? {}
      : { uncheckedEntryIds: [...request.uncheckedEntryIds] }),
  });
}
