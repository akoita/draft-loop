import type { ApiSchemas } from "@draft-loop/client-core/api-client";

import type {
  OpportunityLatestBrief,
  OpportunityRecordResult,
  OpportunitySourceResult,
} from "./bridge.js";

type Brief = ApiSchemas["Opportunity"]["brief"];

/** A source without the page address or file name its provenance may carry: no screen shows them. */
function opportunitySource({
  id,
  classification,
  status,
  provenance,
}: Brief["sources"][number]): OpportunitySourceResult {
  return {
    id,
    kind: provenance.kind,
    classification,
    status,
    checksum: provenance.kind === "approved-url" ? provenance.contentChecksum : provenance.checksum,
    capturedAt: provenance.capturedAt,
    ...("textOrigin" in provenance && provenance.textOrigin !== undefined
      ? { textOrigin: provenance.textOrigin }
      : {}),
  };
}

/** The screens' view of a saved job brief. The API checked the record before it answered. */
export function projectOpportunityRecord({
  workspaceId,
  checksum,
  brief,
  extraction,
}: ApiSchemas["Opportunity"]): OpportunityRecordResult {
  return {
    workspaceId,
    briefId: brief.id,
    version: brief.version,
    priorVersion: brief.priorVersion,
    status: brief.status,
    createdAt: brief.createdAt,
    reviewedAt: brief.reviewedAt,
    checksum,
    sources: brief.sources.map(opportunitySource),
    role: brief.role,
    employer: brief.employer,
    responsibilities: brief.responsibilities,
    requirements: brief.requirements,
    priorities: brief.priorities,
    candidateInstructions: brief.candidateInstructions,
    issues: brief.issues,
    ...(extraction === undefined ? {} : { extraction }),
    ...(brief.jobReading === undefined ? {} : { jobReading: brief.jobReading }),
  };
}

/** The brief fields the latest-brief projection reads; text is only compared, never returned. */
interface LatestBriefRecord {
  /** The service's extraction of this version, when a hosted worker still owes it. */
  readonly extraction?: "pending" | "failed" | "limited";
  readonly brief: {
    readonly id: string;
    readonly version: number;
    readonly status: string;
    readonly requirements: readonly BriefFact[];
    readonly responsibilities?: readonly BriefFact[];
  };
}

/** A requirement or responsibility as the latest-brief projection reads it: id, text, priority. */
interface BriefFact {
  readonly id?: string;
  readonly text?: string;
  readonly priority?: string;
}

function comparableText(text: string | undefined): string | undefined {
  return text?.trim().replace(/\s+/gu, " ").toLocaleLowerCase("en-US");
}

/**
 * How many responsibilities a run checks next to the requirements. A run checks each
 * responsibility like a requirement, except one whose id or text repeats a requirement, which is
 * left to that requirement; this counts them the same way, so setup and coverage agree.
 */
function checkedResponsibilityCount(
  requirements: readonly BriefFact[],
  responsibilities: readonly BriefFact[],
): number {
  const seenIds = new Set(requirements.map(({ id }) => id).filter((id) => id !== undefined));
  const seenTexts = new Set(
    requirements.map(({ text }) => comparableText(text)).filter((text) => text !== undefined),
  );
  let count = 0;
  for (const { id, text } of responsibilities) {
    const comparable = comparableText(text);
    if (
      (id !== undefined && seenIds.has(id)) ||
      (comparable !== undefined && seenTexts.has(comparable))
    ) {
      continue;
    }
    if (id !== undefined) seenIds.add(id);
    if (comparable !== undefined) seenTexts.add(comparable);
    count += 1;
  }
  return count;
}

/**
 * The content-free summary of a workspace's latest brief version: identity, review status,
 * requirement counts and how many responsibilities a run would check beside them. This is what lets setup offer to resume a draft after the app restarts.
 */
export function projectLatestOpportunity(
  workspaceId: string,
  record: LatestBriefRecord,
): OpportunityLatestBrief {
  const { brief } = record;
  return {
    workspaceId,
    briefId: brief.id,
    version: brief.version,
    status: brief.status === "reviewed" ? "reviewed" : "draft",
    requirementCount: brief.requirements.length,
    criticalCount: brief.requirements.filter((requirement) => requirement.priority === "critical")
      .length,
    responsibilityCount: checkedResponsibilityCount(
      brief.requirements,
      brief.responsibilities ?? [],
    ),
    ...(record.extraction === undefined ? {} : { extraction: record.extraction }),
  };
}
