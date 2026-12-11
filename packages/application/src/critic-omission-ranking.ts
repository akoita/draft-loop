import type { OmissionCheckInput, OmissionCheckOmission } from "./critic-omission-check.js";

/*
 * Which left-out accomplishments block (#3768). The omission check runs once per slice of the
 * retrieved evidence and only the first three merged answers block a round (#3756). Kept in
 * slice order, those three were always the first slice's first answers: what blocked depended on
 * where a chunk sat in the retrieval order. A review of a long evidence base blocked on a minor
 * packaging task while a more job-relevant accomplishment stayed a warning.
 */

/** Whether a critic prompt version orders its check's answers: the one that blocks on three. */
export function criticRanksOmissions(templateVersion: string): boolean {
  return templateVersion === "cli-critic-v13";
}

const priorityOrder = ["critical", "high", "medium", "low"];

type Requirement = { readonly id: string; readonly priority?: string | undefined };

/** A theme's place by the best priority among its requirements; a theme with none comes last. */
function themePlaces(
  themes: OmissionCheckInput["themes"],
  requirements: readonly Requirement[],
): ReadonlyMap<string, number> {
  const priorities = new Map(requirements.map(({ id, priority }) => [id, priority]));
  const place = (requirementId: string) => {
    const index = priorityOrder.indexOf(priorities.get(requirementId) ?? "");
    return index === -1 ? priorityOrder.length : index;
  };
  return new Map(
    themes.map(({ id, requirementIds }) => [
      id,
      Math.min(priorityOrder.length, ...requirementIds.map(place)),
    ]),
  );
}

/**
 * The slices' answers as one list, the most job-relevant first:
 *
 * 1. an answer from a chunk a theme cites (the plan's own evidence for what the job values, or
 *    the requirement-evidence map's) before one from a chunk no theme cites;
 * 2. then by the best priority among the requirements of the theme it serves;
 * 3. then by its position in its slice's answer, which lists the most job-relevant first, so
 *    every slice's first answer comes before any slice's second;
 * 4. then by slice order, the retrieval's rank.
 *
 * `slices[i]` is the input whose answer is `checked[i]`.
 */
export function rankOmissionChecks(
  slices: readonly Pick<OmissionCheckInput, "chunks" | "themes">[],
  checked: readonly (readonly OmissionCheckOmission[])[],
  requirements: readonly Requirement[] = [],
): readonly OmissionCheckOmission[] {
  const places = themePlaces(slices[0]?.themes ?? [], requirements);
  const cited = new Set(
    slices.flatMap(({ chunks }) =>
      chunks.filter(({ themeIds }) => themeIds.length > 0).map(({ id }) => id),
    ),
  );
  return checked
    .flatMap((omissions, slice) =>
      omissions.map((omission, position) => ({
        omission,
        uncited: cited.has(omission.chunkId) ? 0 : 1,
        place: places.get(omission.themeId) ?? priorityOrder.length,
        position,
        slice,
      })),
    )
    .sort(
      (left, right) =>
        left.uncited - right.uncited ||
        left.place - right.place ||
        left.position - right.position ||
        left.slice - right.slice,
    )
    .map(({ omission }) => omission);
}
