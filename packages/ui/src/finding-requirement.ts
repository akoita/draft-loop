/**
 * The job requirement a review finding is about, as the renderer reads it.
 *
 * Coverage findings carry only a requirement id. The host resolves the id to
 * the run's requirement text, so a person can tell which requirement each
 * finding means. Findings whose requirement cannot be resolved omit the field.
 */

export interface FindingRequirement {
  readonly id: string;
  /** The requirement text on one line, at most `maximumFindingRequirementTextLength`. */
  readonly text: string;
}

export const maximumFindingRequirementIdLength = 200;
export const maximumFindingRequirementTextLength = 300;

/**
 * The requirement the host attaches to a finding: its text with line breaks
 * collapsed and bounded, or `undefined` without an id or a known text.
 */
export function findingRequirement(
  requirementId: string | undefined,
  requirementTexts: ReadonlyMap<string, string> | undefined,
): FindingRequirement | undefined {
  if (
    requirementId === undefined ||
    requirementId.length === 0 ||
    requirementId.length > maximumFindingRequirementIdLength
  ) {
    return undefined;
  }
  const text = requirementTexts?.get(requirementId);
  if (text === undefined) return undefined;
  const oneLine = text
    .replace(/\s*[\r\n\u2028\u2029]+\s*/gu, " ")
    .trim()
    .slice(0, maximumFindingRequirementTextLength);
  return oneLine === "" ? undefined : { id: requirementId, text: oneLine };
}
