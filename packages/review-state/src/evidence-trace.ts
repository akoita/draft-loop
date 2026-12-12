/*
 * A requirement's evidence path in one run (#3793), as a bounded, read-only projection for a
 * future `get_evidence_trace` agent tool. Retrieval candidates, support grades, the CV
 * selection, draft citations and final findings are recorded apart and are hard to reconcile, so
 * this joins them by pinned ids and gives each evidence item one stable reason code. It returns
 * ids, codes and counts only: no source text, excerpt, grader reason, provider message or draft
 * text. The API route and the MCP registration are follow-ups; they resolve the inputs below
 * from the run's own records after checking the caller's review and evidence scopes.
 */

export const evidenceTraceDispositions = [
  /** The run's records name this evidence for the requirement nowhere before the selection. */
  "never-retrieved",
  /** Retrieved for the requirement, but no usable grade was recorded for the pair. */
  "ungraded",
  /** Graded as not supporting the requirement. */
  "unsupported",
  /** Selected for the CV, but no draft version cites it. */
  "selected-uncited",
  /** Cut by the selection while another selected item supports the requirement. */
  "intentionally-replaced",
  /** Cited by an earlier draft version but not by the final one. */
  "lost-in-revision",
  /** Cited by the final draft version. */
  "retained",
  /** The run's history does not say enough to tell. */
  "unknown",
] as const;
export type EvidenceTraceDisposition = (typeof evidenceTraceDispositions)[number];

export type EvidenceTraceGrade = "supports" | "partly-supports" | "does-not-support";

/** What the run recorded, by ids only; each part is absent when the run did not record it. */
export interface EvidenceTraceRecords {
  readonly workspaceId: string;
  readonly runId: string;
  /** The ledger version the selection pinned, when the run selected. */
  readonly ledger?: { readonly id: string; readonly version: number };
  /** The requirement-evidence map's candidates for each requirement, with their grades. */
  readonly map?: {
    readonly gradingStatus: "graded" | "failed";
    readonly entries: readonly {
      readonly requirementId: string;
      readonly candidates: readonly { readonly id: string; readonly grade?: EvidenceTraceGrade }[];
    }[];
  };
  /** The CV selection's items, when the run selected. */
  readonly selection?: {
    readonly ledger: { readonly id: string; readonly version: number };
    readonly items: readonly {
      readonly entryId: string;
      readonly tier: "must-include" | "should-include" | "cut";
      readonly supports: readonly string[];
    }[];
  };
  /** Each draft version in order, with the evidence ids its blocks cite. */
  readonly drafts?: readonly {
    readonly version: number;
    readonly blocks: readonly { readonly blockId: string; readonly citedIds: readonly string[] }[];
  }[];
  /** Open findings of the latest round that name a requirement. */
  readonly findings?: readonly {
    readonly id: string;
    readonly code: string;
    readonly requirementId?: string;
    readonly entryId?: string;
    readonly blocking: boolean;
  }[];
}

export interface EvidenceTraceRequest {
  readonly workspaceId: string;
  readonly runId: string;
  readonly requirementId: string;
  /** The ledger version the caller expects, when it holds one. */
  readonly ledger?: { readonly id: string; readonly version: number };
  /** Evidence ids the caller asks about besides the run's own candidates, such as a pin. */
  readonly evidenceIds?: readonly string[];
}

export interface EvidenceTraceItem {
  readonly id: string;
  readonly disposition: EvidenceTraceDisposition;
  readonly grade: EvidenceTraceGrade | null;
  readonly tier: "must-include" | "should-include" | "cut" | null;
  /** The final draft's blocks that cite it, by id. */
  readonly blockIds: readonly string[];
}

export type EvidenceTrace =
  | {
      readonly status: "traced";
      readonly runId: string;
      readonly requirementId: string;
      readonly grading: "complete" | "partial" | "failed" | "unknown";
      readonly items: readonly EvidenceTraceItem[];
      readonly findingIds: readonly string[];
      /** What the candidate can do next about this requirement, as stable codes. */
      readonly actions: readonly ("decide-finding" | "request-revision" | "add-evidence")[];
    }
  | { readonly status: "refused"; readonly reason: "other-workspace" | "version-mismatch" };

/** The most evidence items one trace returns, so an agent never reads a whole CV through it. */
export const maximumEvidenceTraceItems = 40;

function byOrder(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** One requirement's evidence path through the run; refuses another workspace or ledger. */
export function evidenceTrace(
  records: EvidenceTraceRecords,
  request: EvidenceTraceRequest,
): EvidenceTrace {
  if (records.workspaceId !== request.workspaceId || records.runId !== request.runId) {
    return { status: "refused", reason: "other-workspace" };
  }
  const pinned = records.selection?.ledger ?? records.ledger;
  if (
    request.ledger !== undefined &&
    (pinned === undefined ||
      pinned.id !== request.ledger.id ||
      pinned.version !== request.ledger.version)
  ) {
    return { status: "refused", reason: "version-mismatch" };
  }
  const { requirementId } = request;
  const candidates =
    records.map?.entries.find((entry) => entry.requirementId === requirementId)?.candidates ?? [];
  const grades = new Map(candidates.map(({ id, grade }) => [id, grade]));
  const items = records.selection?.items ?? [];
  const tiers = new Map(items.map(({ entryId, tier }) => [entryId, tier]));
  const supporting = items.filter(({ supports }) => supports.includes(requirementId));
  const drafts = records.drafts ?? [];
  const final = drafts.at(-1);
  const citedBy = (version: (typeof drafts)[number] | undefined, id: string) =>
    (version?.blocks ?? [])
      .filter(({ citedIds }) => citedIds.includes(id))
      .map(({ blockId }) => blockId);
  const selectedSupport = supporting.some(({ tier }) => tier !== "cut");
  const ids = [
    ...new Set([
      ...candidates.map(({ id }) => id),
      ...supporting.map(({ entryId }) => entryId),
      ...(request.evidenceIds ?? []),
    ]),
  ].sort(byOrder);

  const disposition = (id: string): EvidenceTraceDisposition => {
    if (final !== undefined && citedBy(final, id).length > 0) return "retained";
    if (drafts.slice(0, -1).some((version) => citedBy(version, id).length > 0)) {
      return "lost-in-revision";
    }
    const tier = tiers.get(id);
    if (tier === "cut") return selectedSupport ? "intentionally-replaced" : "unsupported";
    if (tier !== undefined) return final === undefined ? "unknown" : "selected-uncited";
    if (!grades.has(id)) return records.map === undefined ? "unknown" : "never-retrieved";
    const grade = grades.get(id);
    if (grade === undefined) return "ungraded";
    if (grade === "does-not-support") return "unsupported";
    // Supported but neither selected nor cited: the records do not say why, so it stays unknown.
    return "unknown";
  };

  const gradedCount = candidates.filter(({ grade }) => grade !== undefined).length;
  const grading =
    records.map === undefined
      ? "unknown"
      : records.map.gradingStatus === "failed"
        ? "failed"
        : gradedCount < candidates.length
          ? "partial"
          : "complete";
  const traced = ids.slice(0, maximumEvidenceTraceItems).map(
    (id): EvidenceTraceItem => ({
      id,
      disposition: disposition(id),
      grade: grades.get(id) ?? null,
      tier: tiers.get(id) ?? null,
      blockIds: citedBy(final, id),
    }),
  );
  const findings = (records.findings ?? []).filter(
    (finding) => finding.requirementId === requirementId,
  );
  const actions: ("decide-finding" | "request-revision" | "add-evidence")[] = [];
  if (findings.length > 0) actions.push("decide-finding");
  if (
    traced.some(
      ({ disposition: code }) => code === "lost-in-revision" || code === "selected-uncited",
    )
  ) {
    actions.push("request-revision");
  }
  if (!traced.some(({ grade }) => grade === "supports" || grade === "partly-supports")) {
    actions.push("add-evidence");
  }
  return {
    status: "traced",
    runId: records.runId,
    requirementId,
    grading,
    items: traced,
    findingIds: findings.map(({ id }) => id).sort(byOrder),
    actions,
  };
}
