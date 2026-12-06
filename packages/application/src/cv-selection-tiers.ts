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

import type { GradedRequirementEvidenceMap } from "./requirement-evidence-grade.js";
import type { RoleFrame } from "./role-frame.js";

/*
 * Choosing tiers from graded matches (#3539). The rule is deterministic, so a selection can be
 * explained line by line:
 *
 * - must-include: supports a critical or high requirement, or supports any requirement with a
 *   measured outcome.
 * - should-include: partly supports a critical or high requirement, supports a medium or low one,
 *   or shows a measured outcome in a listed role even when no requirement asks for it.
 * - cut: everything else, with the reason.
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
  for (const { requirementId, candidates } of request.graded.entries) {
    candidates.forEach((candidate, index) => {
      const support: Support | undefined = graded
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

function tierOf(
  entry: AccomplishmentLedgerEntry,
  answers: readonly { requirementId: string; support: Support }[],
  priorityOf: ReadonlyMap<string, RequirementPriority>,
  listedRole: boolean,
  graded: boolean,
): Pick<CvSelectionItem, "tier" | "reason"> {
  const measured = entry.strength === "measured-outcome";
  const high = (id: string) => highPriorities.has(priorityOf.get(id) ?? "low");
  const supportsHigh = answers.some((a) => a.support === "supports" && high(a.requirementId));
  const supportsAny = answers.some((a) => a.support === "supports");
  const partlyHigh = answers.some((a) => a.support === "partly-supports" && high(a.requirementId));
  const note = graded ? "" : " (matched by retrieval; grading was unavailable)";
  if (supportsHigh) {
    return { tier: "must-include", reason: `Supports a critical or high requirement.${note}` };
  }
  if (supportsAny && measured) {
    return {
      tier: "must-include",
      reason: `Supports a requirement with a measured outcome.${note}`,
    };
  }
  if (partlyHigh) {
    return {
      tier: "should-include",
      reason: `Partly supports a critical or high requirement.${note}`,
    };
  }
  if (supportsAny) {
    return { tier: "should-include", reason: `Supports a medium or low requirement.${note}` };
  }
  if (measured && listedRole) {
    return {
      tier: "should-include",
      reason: "Shows a measured outcome in a listed role, though no requirement asks for it.",
    };
  }
  if (answers.length > 0) {
    return { tier: "cut", reason: `Only partly supports a medium or low requirement.${note}` };
  }
  return { tier: "cut", reason: "Answers no requirement of this job." };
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
  const items: CvSelectionItem[] = request.ledger.entries
    .filter((entry) => usable.has(entry.id))
    .map((entry) => {
      const answers = (answersByEntry.get(entry.id) ?? []).filter(({ requirementId }) =>
        priorityOf.has(requirementId),
      );
      const listedRole = listed.has(entry.subjectId);
      const chosen = tierOf(entry, answers, priorityOf, listedRole, graded);
      // A kept entry outside the listed roles must answer something; else it is cut.
      const tier =
        chosen.tier !== "cut" && answers.length === 0 && !listedRole ? "cut" : chosen.tier;
      return {
        entryId: entry.id,
        subjectId: entry.subjectId,
        tier,
        answers,
        reason:
          tier === chosen.tier
            ? chosen.reason
            : "Outside the listed roles and answers no requirement.",
      };
    });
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
  });
}
