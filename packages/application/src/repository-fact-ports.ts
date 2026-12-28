import type { ModelSelection } from "@draft-loop/domain";
import type { AccomplishmentLedgerStore } from "@draft-loop/storage/accomplishment-ledgers";
import type { ContentScreeningStore } from "@draft-loop/storage/content-screening";

import { carriedAccomplishmentLedger } from "./accomplishment-ledger-carry.js";
import type { ApplicationMaterialModelExecutor } from "./application-material-model.js";
import { failedCallCostUsd, guardCallCost } from "./call-cost-guard.js";
import { type ContentScreener, screenWith } from "./content-screening.js";
import {
  environmentCredentialResolver,
  providerDataPolicy,
  resolveProviderAuthModes,
} from "./glm-provider-routing.js";
import type { HostedKnowledgeIntake } from "./hosted-knowledge-intake.js";
import type { ApplicationService } from "./index.js";
import type { LocalApplicationDriverOptions } from "./local.js";
import { createProviderAdapter } from "./local-provider-adapter.js";
import { extractRepositoryFacts, repositoryFactsModel } from "./repository-fact-extraction.js";
import {
  currentCareerProfile,
  type RepositoryProfilePorts,
  type RepositoryReadDependencies,
} from "./repository-fact-reading.js";
import { repositorySourceMediaType } from "./repository-fact-source.js";

/** The hosted ports of a repository read (#4201), built by the worker and, for undo, by the API. */

export interface RepositoryFactCall {
  readonly model: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly costUsd: number;
}

/** The read's model calls over the host's provider routes, all of them under the cap it is given. */
export function repositoryFactExtractor(options: {
  readonly allowProviderData: boolean;
  readonly local?: LocalApplicationDriverOptions;
  /** The call's tokens and cost, for the host's log; never the material. */
  readonly onCall?: (call: RepositoryFactCall) => void;
}): Pick<RepositoryReadDependencies, "extract" | "failedCostUsd"> {
  const local = options.local ?? {};
  const authModes =
    local.providerAuthModeConfiguration ?? resolveProviderAuthModes(local.providerAuthMode);
  return {
    failedCostUsd: failedCallCostUsd,
    extract: async (material, known, capUsd, onPart) => {
      const model = repositoryFactsModel();
      let costUsd = 0;
      const executor = guardCallCost(
        {
          execute: async (request: Parameters<ApplicationMaterialModelExecutor["execute"]>[0]) => {
            const adapter = await createProviderAdapter(
              {},
              request.model as ModelSelection,
              options.allowProviderData,
              local.resolveCredential ?? environmentCredentialResolver,
              local.providerClientFactories,
              authModes,
              local.userSessionRunners,
              local.userSessionTimeoutMs,
            );
            const response = await adapter.execute(request as never);
            const callUsd = response.cost.estimatedUsd ?? 0;
            costUsd += callUsd;
            options.onCall?.({
              model: response.modelId,
              inputTokens: response.usage.inputTokens,
              outputTokens: response.usage.outputTokens,
              costUsd: callUsd,
            });
            return response;
          },
        },
        capUsd,
      ) as unknown as ApplicationMaterialModelExecutor;
      const found = await extractRepositoryFacts(
        {
          executor,
          model,
          dataPolicy: providerDataPolicy(model.company, options.allowProviderData, authModes),
          contextId: `repository-facts-${material.repository.commit.slice(0, 12)}`,
          onPart,
        },
        material,
        known,
      ).catch((error: unknown) => {
        if (costUsd === 0) throw error;
        // The calls before the failed one were billed too.
        throw Object.assign(
          new Error("A later call of the repository read failed.", { cause: error }),
          {
            billed: { cost: { estimatedUsd: costUsd + failedCallCostUsd(error) } },
          },
        );
      });
      return { ...found, costUsd };
    },
  };
}

/** The workspace's career profile, with its accomplishment list kept beside each new version. */
export function repositoryProfilePorts(options: {
  readonly service: Pick<
    ApplicationService,
    "listCanonicalCandidateProfileVersions" | "saveAcceptedProfileChanges" | "readWorkspace"
  >;
  readonly root: string;
  readonly ledgers?: Pick<AccomplishmentLedgerStore, "forProfileVersion" | "insert">;
  readonly now?: () => Date;
}): RepositoryProfilePorts {
  const { service, root, ledgers } = options;
  const now = options.now ?? (() => new Date());
  return {
    latest: async () =>
      currentCareerProfile(await service.listCanonicalCandidateProfileVersions({ root })),
    save: async (input) => {
      if (service.saveAcceptedProfileChanges === undefined) {
        throw new Error("This server cannot save profile changes.");
      }
      return service.saveAcceptedProfileChanges({ root, ...input });
    },
    carryForward: async (before, after) => {
      if (ledgers === undefined || after.profile.status !== "reviewed") return;
      // The facts are saved: a list that cannot follow is outdated, never a failed read.
      try {
        const storeId = (await service.readWorkspace(root)).id;
        const { id, version } = before.profile;
        const ledger = await ledgers.forProfileVersion(storeId, id, version);
        const carried =
          ledger === undefined
            ? undefined
            : carriedAccomplishmentLedger(ledger, before, after, now().toISOString());
        if (carried !== undefined) await ledgers.insert(storeId, carried);
      } catch {
        // The accomplishment list is built again when it is next asked for.
      }
    },
  };
}

/**
 * Saves a read's source as `project` evidence with its screening result, so a run that needs
 * every source screened can use it. A source the rules flag is not saved at all: one bad
 * repository must not hold back the person's runs.
 */
export function repositorySourcePublisher(options: {
  readonly intake: Pick<HostedKnowledgeIntake, "addFileSource" | "ensureStore">;
  readonly setEvidenceKind: (knowledgeBaseId: string, sourceId: string) => Promise<void>;
  readonly screener: ContentScreener;
  /** Where results are kept; unset when the deployment screens nothing. */
  readonly screenings?: Pick<ContentScreeningStore, "recordResult">;
}): RepositoryReadDependencies["publish"] {
  const { intake, setEvidenceKind, screener, screenings } = options;
  return async (knowledgeBaseId, { displayName, markdown }) => {
    const result = await screenWith([screener], { text: markdown, kind: "candidate-source" });
    if (result.verdict !== "clear") return undefined;
    const added = await intake.addFileSource({
      knowledgeBaseId,
      displayName,
      mediaType: repositorySourceMediaType,
      bytes: new TextEncoder().encode(markdown),
    });
    if (added.created) {
      await setEvidenceKind(knowledgeBaseId, added.source.id);
      await screenings?.recordResult(
        {
          kind: "knowledge-source-version",
          knowledgeBaseId,
          sourceId: added.source.id,
          sourceVersionId: added.latestVersion.id,
        },
        result,
      );
    }
    return {
      storeId: (await intake.ensureStore()).id,
      knowledgeBaseId,
      sourceId: added.source.id,
      versionId: added.latestVersion.id,
    };
  };
}
