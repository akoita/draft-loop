import type { ApiSchemas } from "@draft-loop/client-core/api-client";

import type { CanonicalCandidateProfileRecordResult } from "./bridge.js";

/**
 * The screens' view of a career profile version. The extraction identity and the knowledge
 * selection stay out: no screen shows them. The API checked the record before it answered.
 */
export function projectCanonicalCandidateProfileRecord({
  workspaceId,
  checksum,
  profile,
}: ApiSchemas["CareerProfile"]): CanonicalCandidateProfileRecordResult {
  const { id, version, parentVersion, status, createdAt, updatedAt, facts, issues } = profile;
  return {
    workspaceId,
    profileId: id,
    version,
    parentVersion,
    status,
    createdAt,
    updatedAt,
    reviewedAt: profile.reviewedAt ?? null,
    checksum,
    facts,
    issues,
  };
}
