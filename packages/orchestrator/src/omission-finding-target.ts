/*
 * Omission findings point at their evidence (#3471). The omission check raises each supported
 * accomplishment the CV leaves out as a `coverage-omitted-accomplishment` finding with no claim,
 * section or requirement, so it used to target the whole draft, and every omission of a round
 * shared one identity: twelve omissions counted as one persisting finding. Its message names
 * the evidence chunk, in the fixed form the application writes:
 * `The CV left out "<accomplishment>" (<chunkId>, <role>; serves <theme>). Move: <move>`.
 * Targeting that chunk keeps distinct omissions distinct and matches one omission across
 * rounds, because chunk ids are stable while the critic's wording is not. When the run has a
 * ledger, the reference opens with the ledger entry the accomplishment states,
 * `(ledger:<entryId> <chunkId>, ...)`, and the entry is the target, so two omissions from one
 * chunk stay distinct (#3581); without a match two omissions from one chunk share a target. A free-form omission message from an older critic prompt
 * names no parseable chunk and keeps the draft-wide target.
 */

const omissionCode = "coverage-omitted-accomplishment";
const checkMessage = /^The CV (?:left out|mentioned only) ".*" \(([^\s,()]+)(?: [^\s,()]+)?, /su;

/** The evidence chunk an omission-check finding names, or undefined for any other finding. */
export function omissionEvidenceId(finding: {
  readonly code?: string | undefined;
  readonly message?: string | undefined;
}): string | undefined {
  if (finding.code !== omissionCode || finding.message === undefined) return undefined;
  return checkMessage.exec(finding.message)?.[1];
}
