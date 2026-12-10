/*
 * Which left-out accomplishments block after a run's first critique (#3758). The omission check
 * blocks a round on the first few omissions of its list, and a long evidence base always holds
 * more than a CV has room for. Were each round to block on its own first few, a revision that
 * answered its omissions would meet new ones every round and the review could never end clean.
 * So once a critique has finished, a later one blocks only on what blocked before: an omission
 * is an error when it blocked in the last checked version and a warning otherwise, whatever the
 * check's own order made of it. A run's first critique is left as the critic returned it, and so
 * is a free-form omission that names no evidence.
 *
 * Two omissions are the same when they name the same evidence and the same accomplishment
 * (#3760). A ledger entry is one accomplishment, so the entry alone decides. A chunk states
 * several, and the critic quotes each in the chunk's words but not always the same ones, so on
 * a chunk the quotes must share at least half of the significant words of the shorter one.
 */

import { omissionEvidenceId } from "./omission-finding-target.js";

interface SeverityFinding {
  readonly code?: string | undefined;
  readonly severity?: string | undefined;
  readonly message?: string | undefined;
}

const ledgerPrefix = "ledger:";
const quotedAccomplishment = /^The CV (?:left out|mentioned only) "(.*?)" \(/su;

/** The words of an omission's quoted accomplishment that tell it from another: four letters up. */
function accomplishmentWords(message: string | undefined): ReadonlySet<string> {
  const quoted = quotedAccomplishment.exec(message ?? "")?.[1] ?? "";
  return new Set(quoted.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
}

function sameAccomplishment(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  // A quote too short to compare cannot tell two accomplishments apart: the evidence decides.
  if (left.size === 0 || right.size === 0) return true;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared * 2 >= Math.min(left.size, right.size);
}

/** The omissions that blocked in these findings: their evidence, with each quoted accomplishment. */
export function blockingOmissions(
  findings: readonly SeverityFinding[],
): ReadonlyMap<string, readonly ReadonlySet<string>[]> {
  const blocked = new Map<string, ReadonlySet<string>[]>();
  for (const finding of findings) {
    const id = finding.severity === "error" ? omissionEvidenceId(finding) : undefined;
    if (id === undefined) continue;
    blocked.set(id, [...(blocked.get(id) ?? []), accomplishmentWords(finding.message)]);
  }
  return blocked;
}

function blockedBefore(
  finding: SeverityFinding,
  id: string,
  blocked: ReadonlyMap<string, readonly ReadonlySet<string>[]>,
): boolean {
  const before = blocked.get(id);
  if (before === undefined) return false;
  if (id.startsWith(ledgerPrefix)) return true;
  const words = accomplishmentWords(finding.message);
  return before.some((earlier) => sameAccomplishment(earlier, words));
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
  const blocked = blockingOmissions(checkedBefore);
  let changed = false;
  const carried = (findings as readonly SeverityFinding[]).map((finding) => {
    const id =
      typeof finding === "object" && finding !== null ? omissionEvidenceId(finding) : undefined;
    if (id === undefined) return finding;
    const severity = blockedBefore(finding, id, blocked) ? "error" : "warning";
    if (finding.severity === severity) return finding;
    changed = true;
    return { ...finding, severity };
  });
  return changed ? { ...execution, output: { ...execution.output, findings: carried } } : execution;
}
