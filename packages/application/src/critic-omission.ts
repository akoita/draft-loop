/** A supported, job-relevant accomplishment the CV leaves out or reduces to a bare mention. */
export const omittedAccomplishmentCode = "coverage-omitted-accomplishment";

/** The most omission findings one critique may block with; every later one becomes a warning. */
export const maximumBlockingOmissionFindings = 3;

export function isOmissionFindingCode(code: string): boolean {
  return code === omittedAccomplishmentCode;
}

/**
 * Enforce the blocking cap on a parsed critique: the first `maximumBlockingOmissionFindings` omission errors, in the
 * critic's order, keep blocking and every later one becomes a warning, so one critique cannot
 * fill the blockers with omissions. Every other finding is returned untouched.
 */
export function capBlockingOmissions<
  T extends { readonly code: string; readonly severity: string },
>(findings: readonly T[]): readonly T[] {
  let blocking = 0;
  return findings.map((finding) => {
    if (!isOmissionFindingCode(finding.code) || finding.severity !== "error") return finding;
    blocking += 1;
    return blocking <= maximumBlockingOmissionFindings
      ? finding
      : { ...finding, severity: "warning" };
  });
}
