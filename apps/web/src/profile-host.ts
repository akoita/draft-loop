import {
  type ApiClient,
  ApiRequestError,
  type ApiSchemas,
} from "@draft-loop/client-core/api-client";
import { canonicalCandidateProfileGenerationCancelledMessage } from "@draft-loop/ui/bridge";
import type { HostProfileCapabilities } from "@draft-loop/ui/native";
import { reviewedProfileCatalog, savedProfileSummaries } from "@draft-loop/ui/profile-catalog";
import { projectCanonicalCandidateProfileRecord } from "@draft-loop/ui/profile-projection";
import { t } from "@lingui/core/macro";
import { refuse } from "./bridge-refusal.js";
import { isConsentProvider } from "./consent-model.js";
import type { HostCall } from "./host-call.js";
import { addTransmissionProviders } from "./transmission-grant.js";

function isTransmissionRefusal(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    error.status === 409 &&
    error.code === "transmission_consent_required"
  );
}

export interface DerivationWait {
  /** How long to wait between reads of a running derivation. Defaults to two seconds. */
  readonly pollMs?: number;
  /** Waits between reads; a timer when unset, replaced in tests. */
  readonly sleep?: (ms: number) => Promise<void>;
}

const defaultPollMs = 2_000;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Why a hosted derivation ended without a version, in the desktop's words where it has them. */
function derivationFailure(state: ApiSchemas["CareerProfileDerivation"]): never {
  if (state.status === "cancelled")
    return refuse(canonicalCandidateProfileGenerationCancelledMessage());
  if (state.status !== "failed") return refuse(t`The career profile could not be derived.`);
  if (state.reason === "consent-required") {
    return refuse(
      t`The candidate's consent does not cover sending this evidence to the workspace's providers.`,
    );
  }
  if (state.reason === "record-erased") return refuse(t`This candidate's data was erased.`);
  return refuse(state.message ?? t`The career profile could not be derived. Try again.`);
}

type ProfileHost = Required<
  Omit<HostProfileCapabilities, "factUsage" | "factSuggestions" | "ledger">
>;

/**
 * The career profile of the workspace on screen, over the profile routes (ADR 0011, D9). A
 * derivation runs on the worker, so deriving waits for the version it saves while the screens read
 * its progress or cancel it.
 */
export function createProfile(
  client: ApiClient,
  call: HostCall,
  workspaceId: string,
  options: DerivationWait = {},
): ProfileHost {
  const sleep = options.sleep ?? wait;
  const pollMs = options.pollMs ?? defaultPollMs;
  const profilePath = (profileId: string) => ({ path: { workspaceId, profileId } });
  const derivation = async (profileId: string) => {
    try {
      return await client.call(
        "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/derivation",
        profilePath(profileId),
      );
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 404) return undefined;
      throw error;
    }
  };
  // The catalog and the summaries come from the same large list, and a page asks for both at once:
  // calls made while one is on its way share its answer. A finished read is never reused.
  const reading = new Map<string, Promise<readonly ApiSchemas["CareerProfile"][]>>();
  const savedVersions = (workspace: string) => {
    const underWay = reading.get(workspace);
    if (underWay !== undefined) return underWay;
    const read = client
      .call("GET /v1/workspaces/{workspaceId}/profiles", { path: { workspaceId: workspace } })
      .then(({ versions }) => versions)
      .finally(() => reading.delete(workspace));
    reading.set(workspace, read);
    return read;
  };

  return {
    deriveCanonicalCandidateProfile: ({
      profileId,
      providerTransmissionApproved,
      fullExtraction,
    }) =>
      call("profile.derive", async () => {
        const approved = providerTransmissionApproved === true;
        const queue = () =>
          client.call("POST /v1/workspaces/{workspaceId}/profiles/{profileId}/derivation", {
            ...profilePath(profileId),
            body: {
              providerDataApproved: approved,
              ...(fullExtraction === true ? { fullExtraction: true } : {}),
            },
          });
        try {
          await queue();
        } catch (error) {
          // In sign-in mode the record's grant must name the author's company (#2811). The
          // person just ticked the box that says the evidence goes there, so that tick is
          // recorded as the grant, keeping every provider it already named, and the call is
          // made once more. Without the tick, or for any other refusal, the error stands.
          if (!approved || !isTransmissionRefusal(error)) throw error;
          const workspace = await client.call("GET /v1/workspaces/{workspaceId}", {
            path: { workspaceId },
          });
          const company = workspace.author.company;
          if (!isConsentProvider(company)) throw error;
          await addTransmissionProviders(
            client,
            workspaceId,
            [company],
            t`Career profile: send career evidence to build the profile`,
          );
          await queue();
        }
        for (;;) {
          const state = await derivation(profileId);
          if (state?.status === "derived") {
            const record = await client.call(
              "GET /v1/workspaces/{workspaceId}/profiles/{profileId}",
              { ...profilePath(profileId), query: { version: state.version } },
            );
            // The worker's totals for this derivation ride on the version it saved (#2815).
            return {
              ...projectCanonicalCandidateProfileRecord(record),
              ...(state.reusedSourceCount === undefined || state.extractedSourceCount === undefined
                ? {}
                : {
                    reusedSourceCount: state.reusedSourceCount,
                    extractedSourceCount: state.extractedSourceCount,
                  }),
              ...(state.usage === undefined ? {} : { derivationUsage: state.usage }),
            };
          }
          if (state === undefined || state.status !== "pending") {
            return derivationFailure(state ?? { status: "failed", reason: "failed" });
          }
          await sleep(pollMs);
        }
      }),
    getCanonicalCandidateProfileProgress: (profileId) =>
      call("profile.progress", async () => {
        const state = await derivation(profileId);
        if (state?.status !== "pending") return { active: false };
        if (!state.started) return { active: true, queued: true };
        return {
          active: true,
          ...(state.completedCalls === undefined || state.plannedCalls === undefined
            ? {}
            : { completedCalls: state.completedCalls, plannedCalls: state.plannedCalls }),
        };
      }),
    cancelCanonicalCandidateProfileGeneration: (profileId) =>
      call("profile.cancel", () =>
        client.call(
          "DELETE /v1/workspaces/{workspaceId}/profiles/{profileId}/derivation",
          profilePath(profileId),
        ),
      ),
    getCanonicalCandidateProfile: (profileId, version) =>
      call("profile.get", async () =>
        projectCanonicalCandidateProfileRecord(
          await client.call("GET /v1/workspaces/{workspaceId}/profiles/{profileId}", {
            ...profilePath(profileId),
            ...(version === undefined ? {} : { query: { version } }),
          }),
        ),
      ),
    listCanonicalCandidateProfileVersions: (profileId) =>
      call("profile.list", async () => {
        const { versions } = await client.call(
          "GET /v1/workspaces/{workspaceId}/profiles/{profileId}/versions",
          profilePath(profileId),
        );
        return {
          workspaceId,
          profileId,
          versions: versions.map(projectCanonicalCandidateProfileRecord),
        };
      }),
    getCandidateProfileFreshness: (workspace, profileId) =>
      call("profile.freshness", () =>
        client.call("GET /v1/workspaces/{workspaceId}/profiles/{profileId}/freshness", {
          path: { workspaceId: workspace, profileId },
        }),
      ),
    estimateCanonicalCandidateProfileDerivation: ({ profileId, fullExtraction }) =>
      call("profile.estimate", () =>
        client.call("GET /v1/workspaces/{workspaceId}/profiles/{profileId}/derivation-estimate", {
          ...profilePath(profileId),
          ...(fullExtraction === true ? { query: { fullExtraction: "true" as const } } : {}),
        }),
      ),
    editCanonicalCandidateProfile: ({ profileId, expectedVersion, patch }) =>
      call("profile.edit", async () => {
        const record = await client.call(
          "PATCH /v1/workspaces/{workspaceId}/profiles/{profileId}",
          {
            ...profilePath(profileId),
            body: { expectedVersion, patch },
          },
        );
        return projectCanonicalCandidateProfileRecord(record);
      }),
    reviewCanonicalCandidateProfile: (profileId, expectedVersion) =>
      call("profile.review", async () =>
        projectCanonicalCandidateProfileRecord(
          await client.call("POST /v1/workspaces/{workspaceId}/profiles/{profileId}/review", {
            ...profilePath(profileId),
            body: { expectedVersion },
          }),
        ),
      ),
    // The simple path rebuilds the profile on its own only for a company already agreed to.
    getTransmissionGrant: () =>
      call("consent.transmission-grant", async () => {
        const consents = await client.call("GET /v1/workspaces/{workspaceId}/consents", {
          path: { workspaceId },
        });
        const current = consents.current["provider-transmission"];
        return {
          providers:
            current?.action === "granted" ? current.providers.filter(isConsentProvider) : [],
        };
      }),
    listReviewedCanonicalCandidateProfiles: (workspace) =>
      call("profile.catalog", async () => ({
        workspaceId: workspace,
        profiles: reviewedProfileCatalog(await savedVersions(workspace)),
      })),
    listCanonicalCandidateProfileSummaries: (workspace) =>
      call("profile.catalog", async () => savedProfileSummaries(await savedVersions(workspace))),
  };
}
