/*
 * Which left-out accomplishments block after a run's first critique (#3758). The omission check
 * blocks a round on the first few omissions of its list, and a long evidence base always holds
 * more than a CV has room for. Were each round to block on its own first few, a revision that
 * answered its omissions would meet new ones every round and the review could never end clean.
 * So once a critique has finished, a later one blocks only on what blocked before: an omission
 * is an error when its evidence blocked in the last checked version and a warning otherwise,
 * whatever the check's own order made of it. A run's first critique is left as the critic
 * returned it, and so is a free-form omission that names no evidence.
 */

import { omissionEvidenceId } from "./omission-finding-target.js";

interface SeverityFinding {
  readonly code?: string | undefined;
  readonly severity?: string | undefined;
  readonly message?: string | undefined;
}

/** The evidence of the omissions that blocked in these findings. */
export function blockingOmissionEvidenceIds(
  findings: readonly SeverityFinding[],
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const finding of findings) {
    const id = finding.severity === "error" ? omissionEvidenceId(finding) : undefined;
    if (id !== undefined) ids.add(id);
  }
  return ids;
}

/**
 * A critic's answer with its omissions blocking only where they blocked in the last checked
 * version. `checkedBefore` is that version's findings, or undefined on a run's first critique.
 */
export function withCarriedOmissionBlocking<
  Execution extends { readonly output: { readonly findings?: unknown } },
>(execution: Execution, checkedBefore: readonly SeverityFinding[] | undefined): Execution {
  const findings = execution.output?.findings;
  if (checkedBefore === undefined || !Array.isArray(findings)) return execution;
  const blockedBefore = blockingOmissionEvidenceIds(checkedBefore);
  let changed = false;
  const carried = (findings as readonly SeverityFinding[]).map((finding) => {
    const id =
      typeof finding === "object" && finding !== null ? omissionEvidenceId(finding) : undefined;
    if (id === undefined) return finding;
    const severity = blockedBefore.has(id) ? "error" : "warning";
    if (finding.severity === severity) return finding;
    changed = true;
    return { ...finding, severity };
  });
  return changed ? { ...execution, output: { ...execution.output, findings: carried } } : execution;
}
