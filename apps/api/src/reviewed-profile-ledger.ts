import type { ApplicationService } from "@draft-loop/application";
import { followedAccomplishmentLedger } from "@draft-loop/application/accomplishment-ledger-follow";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";

import type { AccomplishmentLedgers } from "./ledger-routes.js";

/**
 * Brings the accomplishment list to a profile version the person just reviewed, without a model
 * call (#4062). `ledgers` is read per call: a tenant's store exists only inside its request.
 */
export function reviewedProfileLedger(options: {
  readonly service: ApplicationService;
  readonly workspaceRoot: (workspaceId: string) => string;
  readonly ledgers: () => AccomplishmentLedgers;
}) {
  return async (
    workspaceId: string,
    reviewed: CanonicalCandidateProfileVersionRecord,
  ): Promise<void> => {
    const root = options.workspaceRoot(workspaceId);
    await followedAccomplishmentLedger(
      {
        workspaceId: (await options.service.readWorkspace(root)).id,
        store: options.ledgers().store,
        version: async (profileId, version) =>
          (await options.service.listCanonicalCandidateProfileVersions({ root, profileId })).find(
            ({ profile }) => profile.version === version,
          ),
        now: () => new Date().toISOString(),
      },
      reviewed,
    );
  };
}
