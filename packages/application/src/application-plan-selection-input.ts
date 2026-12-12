import type { JobRequirement, ScoredEvidenceChunk } from "@draft-loop/domain";
import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import type { CvSelection } from "@draft-loop/schemas/cv-selection";

/*
 * The run's CV selection as the plan reads it (#3792). The plan step ran the selection but planned
 * without it, while the writer got the selection as a separate list: a plan could cut a theme
 * whose example the writer was then told to include. From `cli-author-v28` the plan calls read a
 * bounded projection: per requirement the preferred example and its substitutes, the entries cut
 * on purpose, and the requirements no citable entry answers.
 *
 * The projection is guidance, never evidence: an example names the retrievedEvidence ids whose
 * text holds the entry's quoted words, and an entry no retrieved chunk states is not offered as
 * an example. Only the entry's short action is sent, never its excerpt.
 */

/** The selection and the ledger entries it was made over, as the hook keeps them for the plan. */
export interface PlanSelectionSource {
  readonly selection: Pick<CvSelection, "roles" | "items" | "unansweredRequirementIds">;
  readonly entries: readonly AccomplishmentLedgerEntry[];
}

export interface PlanSelectionExample {
  readonly entryId: string;
  readonly role: string;
  readonly tier: "must-include" | "should-include";
  readonly support: "supports" | "partly-supports";
  /** The entry's action, shortened; a pointer to what the evidence states, not proof. */
  readonly fact: string;
  readonly evidenceChunkIds: readonly string[];
}

export interface PlanCvSelection {
  readonly requirements: readonly {
    readonly requirementId: string;
    readonly preferred: PlanSelectionExample;
    readonly alternatives: readonly PlanSelectionExample[];
  }[];
  /** Entries the selection left out on purpose. */
  readonly cuts: readonly {
    readonly entryId: string;
    readonly role: string;
    readonly fact: string;
  }[];
  /** Requirements no citable kept entry answers. */
  readonly gaps: readonly string[];
}

export const maximumPlanSelectionRequirements = 40;
export const maximumPlanSelectionAlternatives = 2;
export const maximumPlanSelectionCuts = 12;
export const maximumPlanSelectionEvidenceIds = 3;
export const maximumPlanSelectionFactLength = 160;

/** Added to the plan calls' instructions from `cli-author-v28`, when the run has a selection. */
export const planSelectionInstructions =
  " When selectionPlan is present, it is the candidate's accomplishments already chosen for this job, read against the requirements. selectionPlan.requirements gives, for a context.requirements[].id, the preferred example and up to two alternatives, each with its role, its tier (must-include or should-include), a short fact and the retrievedEvidence IDs that state it. selectionPlan.cuts lists accomplishments left out on purpose, and selectionPlan.gaps lists the requirement ids no citable accomplishment answers. Prefer the preferred examples' evidence in the themes of their requirements, keep the theme of a requirement that has a must-include example, never list under cuts something that holds a preferred or must-include example, and treat a requirement in selectionPlan.gaps as unproven unless retrievedEvidence itself proves it. selectionPlan is a choice, not evidence: a fact in it proves nothing, cite only retrievedEvidence IDs, and a candidate direction takes precedence over it.";

function normalized(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const minimumExcerptLength = 24;

function shortFact(text: string): string {
  const trimmed = text.trim();
  return trimmed.length <= maximumPlanSelectionFactLength
    ? trimmed
    : `${trimmed.slice(0, maximumPlanSelectionFactLength - 1).trimEnd()}…`;
}

const tierRank = { "must-include": 0, "should-include": 1 } as const;
const supportRank = { supports: 0, "partly-supports": 1 } as const;

/**
 * The plan's view of a selection; undefined when it has nothing to say. Order is deterministic:
 * requirements in the job's order, examples by support, then tier, then the selection's order.
 */
export function planCvSelection(
  source: PlanSelectionSource,
  retrievedEvidence: readonly Pick<ScoredEvidenceChunk, "id" | "text">[],
  requirements: readonly Pick<JobRequirement, "id">[],
): PlanCvSelection | undefined {
  const { selection } = source;
  const entryById = new Map(source.entries.map((entry) => [entry.id, entry]));
  const roleLabel = new Map(
    selection.roles.map((role) => [
      role.subjectId,
      [role.role, role.employer].filter((part) => part !== undefined && part !== "").join(", "),
    ]),
  );
  const chunks = retrievedEvidence.map(({ id, text }) => ({ id, text: normalized(text) }));
  const evidenceOf = (entry: AccomplishmentLedgerEntry): readonly string[] => {
    if (entry.action.basis !== "quoted") return [];
    const excerpt = normalized(entry.action.excerpt);
    if (excerpt.length < minimumExcerptLength) return [];
    return chunks
      .filter(({ text }) => text.includes(excerpt))
      .slice(0, maximumPlanSelectionEvidenceIds)
      .map(({ id }) => id);
  };
  const kept = selection.items.flatMap((item, order) => {
    const entry = entryById.get(item.entryId);
    if (entry === undefined || item.tier === "cut") return [];
    return [{ item, entry, order, tier: item.tier, evidenceChunkIds: evidenceOf(entry) }];
  });
  const answered: PlanCvSelection["requirements"][number][] = [];
  const gaps: string[] = [];
  for (const { id } of requirements.slice(0, maximumPlanSelectionRequirements)) {
    const requirementId: string = id;
    const examples = kept
      .flatMap((candidate) => {
        const answer = candidate.item.answers.find(
          (given) => given.requirementId === requirementId,
        );
        return answer === undefined || candidate.evidenceChunkIds.length === 0
          ? []
          : [{ ...candidate, support: answer.support }];
      })
      .sort(
        (left, right) =>
          supportRank[left.support] - supportRank[right.support] ||
          tierRank[left.tier] - tierRank[right.tier] ||
          left.order - right.order,
      )
      .map(
        ({ item, entry, tier, support, evidenceChunkIds }): PlanSelectionExample => ({
          entryId: item.entryId,
          role: roleLabel.get(item.subjectId) ?? "",
          tier,
          support,
          fact: shortFact(entry.action.value),
          evidenceChunkIds,
        }),
      );
    const [preferred, ...others] = examples;
    if (preferred === undefined) gaps.push(requirementId);
    else {
      answered.push({
        requirementId,
        preferred,
        alternatives: others.slice(0, maximumPlanSelectionAlternatives),
      });
    }
  }
  const cuts = selection.items
    .flatMap((item) => {
      const entry = entryById.get(item.entryId);
      return entry === undefined || item.tier !== "cut"
        ? []
        : [
            {
              entryId: item.entryId,
              role: roleLabel.get(item.subjectId) ?? "",
              fact: shortFact(entry.action.value),
            },
          ];
    })
    .slice(0, maximumPlanSelectionCuts);
  if (answered.length === 0 && cuts.length === 0) return undefined;
  return { requirements: answered, cuts, gaps };
}
