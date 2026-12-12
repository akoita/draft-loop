import type { JobRequirement } from "@draft-loop/domain";
import type { AuthorRevisionEdit, DraftArtifact } from "@draft-loop/schemas";
import { isRequirementCoveredByBlock } from "@draft-loop/validation";

/*
 * What a shortening request may not cost (#3785). Page fitting protected header lines, role lines
 * and new text, but an older bullet that alone covers a priority requirement could be cut, and a
 * request could cut far more than the page needed. Two rules, read without a model:
 *
 * - A block whose removal alone would uncover a critical or high requirement stays, and a patch
 *   that uncovers one loses the edits that do it.
 * - Of the edits a request returns, only as many as the page target needs are used.
 */

type Sections = Pick<DraftArtifact, "sections">;
type Requirement = Pick<JobRequirement, "text" | "priority">;

const isPriority = ({ priority }: Requirement) => priority === "critical" || priority === "high";

function without(artifact: Sections, blockId: string): Sections {
  return {
    sections: artifact.sections.map((section) => ({
      ...section,
      blocks: section.blocks.filter(({ id }) => id !== blockId),
    })),
  };
}

/** The priority requirements the draft covers, by the deterministic block-local rule. */
export function coveredPriorityRequirements(
  artifact: Sections,
  requirements: readonly Requirement[],
): readonly Requirement[] {
  return requirements.filter(
    (requirement) => isPriority(requirement) && isRequirementCoveredByBlock(requirement, artifact),
  );
}

/** The blocks that are the draft's only cover of a priority requirement. */
export function soleProofBlockIds(
  artifact: Sections,
  requirements: readonly Requirement[],
): ReadonlySet<string> {
  const covered = coveredPriorityRequirements(artifact, requirements);
  if (covered.length === 0) return new Set();
  return new Set(
    artifact.sections
      .flatMap(({ blocks }) => blocks)
      .filter(({ id }) => {
        const rest = without(artifact, id);
        return covered.some((requirement) => !isRequirementCoveredByBlock(requirement, rest));
      })
      .map(({ id }) => id),
  );
}

/**
 * The edits of a shortening patch to use. `apply` builds the draft a set of edits gives, or
 * undefined when they cannot be applied; `fits` says whether a draft is within its page target.
 *
 * First the edits that uncover a priority requirement go, largest block first, until the patch
 * uncovers none; when none can be found the patch is refused (no edits). Then, when the patch
 * brings the draft within its pages, every edit the fit does not need is given back, largest block
 * first, so the draft keeps as much as its pages hold.
 */
export function pageFitEditsToUse(input: {
  readonly edits: readonly AuthorRevisionEdit[];
  readonly artifact: Sections;
  readonly requirements: readonly Requirement[];
  /** Lines each block takes in the exported layout. */
  readonly lines: ReadonlyMap<string, number>;
  readonly apply: (edits: readonly AuthorRevisionEdit[]) => DraftArtifact | undefined;
  readonly fits: (artifact: DraftArtifact) => boolean;
}): readonly AuthorRevisionEdit[] {
  const { apply, fits } = input;
  const covered = coveredPriorityRequirements(input.artifact, input.requirements);
  const keepsProof = (artifact: Sections) =>
    covered.every((requirement) => isRequirementCoveredByBlock(requirement, artifact));
  const largestFirst = [...input.edits].sort(
    (left, right) =>
      (input.lines.get(right.blockId ?? "") ?? 0) - (input.lines.get(left.blockId ?? "") ?? 0),
  );
  let used = [...input.edits];
  let patched = apply(used);
  if (patched === undefined) return [];
  for (const edit of largestFirst) {
    if (keepsProof(patched)) break;
    const fewer = used.filter((candidate) => candidate !== edit);
    const next = apply(fewer);
    if (next === undefined) continue;
    const lostBefore = covered.filter((r) => !isRequirementCoveredByBlock(r, patched as Sections));
    if (lostBefore.some((requirement) => isRequirementCoveredByBlock(requirement, next))) {
      used = fewer;
      patched = next;
    }
  }
  if (!keepsProof(patched) || used.length === 0) return [];
  if (!fits(patched)) return used;
  for (const edit of largestFirst) {
    if (!used.includes(edit) || used.length === 1) continue;
    const fewer = used.filter((candidate) => candidate !== edit);
    const next = apply(fewer);
    if (next !== undefined && fits(next)) used = fewer;
  }
  return used;
}
