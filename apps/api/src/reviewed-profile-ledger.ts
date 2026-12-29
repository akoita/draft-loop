import type { ApplicationService } from "@draft-loop/application";
import { followedAccomplishmentLedger } from "@draft-loop/application/accomplishment-ledger-follow";
import type { AccomplishmentLedger } from "@draft-loop/schemas/accomplishment-ledger";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";
import type { AccomplishmentLedgerStore } from "@draft-loop/storage/accomplishment-ledgers";

/** The calls that read a list and keep the version brought up to date. */
export type FollowedLedgerStore = Pick<
  AccomplishmentLedgerStore,
  "forProfileVersion" | "newestForProfile" | "insert"
>;

/**
 * The accomplishment list of a reviewed profile version, brought up to date from its facts with no
 * model call. `ledgers` is read per call: a tenant's store exists only inside its request.
 */
export function reviewedProfileLedger(options: {
  readonly service: Pick<
    ApplicationService,
    "listCanonicalCandidateProfileVersions" | "readWorkspace"
  >;
  readonly workspaceRoot: (workspaceId: string) => string;
  readonly ledgers: () => FollowedLedgerStore;
  readonly now?: () => Date;
}) {
  const now = options.now ?? (() => new Date());
  return async (
    workspaceId: string,
    reviewed: CanonicalCandidateProfileVersionRecord,
  ): Promise<AccomplishmentLedger | undefined> => {
    const root = options.workspaceRoot(workspaceId);
    return followedAccomplishmentLedger(
      {
        // The store keys lists by the workspace's own id, not by the name in the path (#3658).
        workspaceId: (await options.service.readWorkspace(root)).id,
        store: options.ledgers(),
        version: async (profileId, version) =>
          (await options.service.listCanonicalCandidateProfileVersions({ root, profileId })).find(
            ({ profile }) => profile.version === version,
          ),
        now: () => now().toISOString(),
      },
      reviewed,
    );
  };
}
