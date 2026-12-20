import { type ApplicationService, catalogModelPricing } from "@draft-loop/application";
import { failedCallCostUsd, guardCallCost } from "@draft-loop/application/call-cost-guard";
import {
  findProjectNames,
  maximumProjectNameCharacters,
  projectNameModel,
  projectNamePromptVersion,
  unnamedProjects,
} from "@draft-loop/application/project-name-suggestions";
import {
  type FactSuggestion,
  type FactSuggestionChange,
  factSuggestionDedupeKey,
  factSuggestionSchemaVersion,
} from "@draft-loop/domain/fact-suggestion";
import { CallCostBudgetError } from "@draft-loop/orchestrator";
import { containsSecretLikeContent } from "@draft-loop/schemas/work-journal";
import type { ConsentLedger } from "@draft-loop/storage/consent-ledger";
import type { FactSuggestionStore } from "@draft-loop/storage/fact-suggestions";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  type ApplicationMaterialParts,
  errors,
  permitsAnthropic,
  providerFailureOf,
} from "./application-material-routes.js";
import { consentRecordId } from "./consent-routes.js";
import { apiError } from "./errors.js";

/**
 * Name my projects (#3989): one call to the economy model over the passages of each project the
 * newest profile version does not name. Each name the passages state is filed as a suggested
 * update, so nothing changes the profile until a person accepts it. The route logs ids, counts,
 * token counts and the cost, never a passage or a name.
 */

export const projectNamesPath = "/v1/workspaces/:workspaceId/profiles/:profileId/project-names";
/** The person's own answer for one project: no model call (#3992). */
export const projectNameAnswersPath = `${projectNamesPath}/answers`;

/** The most one pass spends. A profile priced above it is refused before the call. */
export const projectNamesMaxCostUsd = 0.25;
/** Pending suggestions a profile holds before the pass files no more, as for agents. */
export const projectNamesPendingLimit = 100;

export interface ProjectNameRoutesOptions {
  readonly service: Pick<ApplicationService, "getCanonicalCandidateProfile" | "readWorkspace">;
  readonly workspaceRoot: (workspaceId: string) => string;
  readonly store: Pick<FactSuggestionStore, "insert" | "holderOfKey" | "countPending">;
  readonly material: Pick<ApplicationMaterialParts, "route" | "allowProviderData">;
  readonly consents?: ConsentLedger;
  readonly now?: () => Date;
}

const params = z.strictObject({ workspaceId: z.string().min(1), profileId: z.string().min(1) });

const responseSchema = z.strictObject({
  profileVersion: z.number().int().describe("The profile version that was read."),
  unnamedProjects: z.number().int().describe("Projects with no name fact in that version."),
  readProjects: z.number().int().describe("Unnamed projects the call read."),
  suggested: z.number().int().describe("Names filed as new suggested updates."),
  alreadySuggested: z
    .number()
    .int()
    .describe("Names found that were suggested before, pending or decided."),
  model: z.strictObject({ provider: z.string(), model: z.string() }).nullable(),
  promptVersion: z.string().nullable(),
  costUsd: z.number(),
});

const answerBody = z.strictObject({
  subjectId: z.string().min(1).max(200).describe("The project's subject in the profile."),
  name: z
    .string()
    .trim()
    .min(1)
    .max(maximumProjectNameCharacters)
    .describe("What the person calls the project, in their own words."),
});

const answerResponse = z.strictObject({
  suggestionId: z.string().describe("The pending suggestion that holds the answer."),
});

const newSuggestionId = () => `fsg_${globalThis.crypto.randomUUID().replaceAll("-", "")}`;

export function registerProjectNameRoutes(
  parent: FastifyInstance,
  options: ProjectNameRoutesOptions,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  const { service, workspaceRoot, store, material, consents } = options;
  const now = options.now ?? (() => new Date());

  app.post(
    projectNameAnswersPath,
    {
      schema: {
        summary: "File the name a person gives a project their documents do not name",
        description:
          'Files a pending suggested update that adds a project fact with the field "name", quoting the person\'s own words, for a project that has no name fact in the newest profile version. No model call. The profile changes when the suggestion is accepted. 404 when the profile does not exist or the subject is not an unnamed project of it; 409 name_already_decided when the same name was accepted or rejected before; 422 when the name looks like a secret. Only people may call it.',
        params,
        body: answerBody,
        response: { 200: answerResponse, ...errors },
      },
    },
    async (request, reply) => {
      const { workspaceId, profileId } = request.params;
      const { subjectId, name } = request.body;
      const record = await service.getCanonicalCandidateProfile({
        root: workspaceRoot(workspaceId),
        profileId,
      });
      if (
        record === undefined ||
        !unnamedProjects(record.profile.facts).some((project) => project.subjectId === subjectId)
      ) {
        return reply
          .code(404)
          .send(apiError("not_found", "No such unnamed project in this career profile."));
      }
      if (containsSecretLikeContent(name)) {
        return reply
          .code(422)
          .send(apiError("secret_like_content", "That looks like a key or a password."));
      }
      const change: FactSuggestionChange = {
        kind: "add",
        category: "project",
        subjectId,
        field: "name",
        value: name,
      };
      const dedupeKey = factSuggestionDedupeKey(change);
      const holder = await store.holderOfKey(workspaceId, profileId, dedupeKey);
      if (holder !== undefined) {
        if (holder.status === "pending") return reply.send({ suggestionId: holder.id });
        return reply
          .code(409)
          .send(
            apiError(
              "name_already_decided",
              "This name was accepted or rejected before for this profile.",
            ),
          );
      }
      const suggestion: FactSuggestion = {
        schemaVersion: factSuggestionSchemaVersion,
        id: newSuggestionId(),
        profileId,
        baseVersionId: `version-${record.profile.version}`,
        change,
        quote: name,
        speaker: "candidate",
        origin: { kind: "project-naming" },
        dedupeKey,
        status: "pending",
        createdAt: now().toISOString(),
      };
      await store.insert(workspaceId, suggestion);
      request.log.info(
        { workspaceId, profileId, suggestionId: suggestion.id },
        "project name answered",
      );
      return reply.send({ suggestionId: suggestion.id });
    },
  );

  app.post(
    projectNamesPath,
    {
      schema: {
        summary: "Suggest names for the projects a career profile does not name",
        description: `Makes one model call over the candidate's own quoted passages of each project that has no name fact in the newest profile version, at most 60 projects and 3,000 characters a project. A name is kept only when it occurs word for word in a passage of its project. Each one is filed as a pending suggested update that adds a project fact with the field "name"; the profile changes only when a person accepts it. A profile with every project named makes no call. Counted in the plan's model calls per day. 404 when the profile does not exist; 409 consent_required without the consent to send material to Anthropic; 409 cost_cap_reached when the call could pass US$${projectNamesMaxCostUsd}; 503 when no model is configured or model calls are paused. Only people may call it.`,
        params,
        response: { 200: responseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { workspaceId, profileId } = request.params;
      const record = await service.getCanonicalCandidateProfile({
        root: workspaceRoot(workspaceId),
        profileId,
      });
      if (record === undefined) {
        return reply.code(404).send(apiError("not_found", "No such career profile."));
      }
      const { profile } = record;
      if (material.route === undefined || !material.allowProviderData) {
        return reply
          .code(503)
          .send(apiError("model_unavailable", "No model is configured for this step."));
      }
      const recordId = await consentRecordId(service, workspaceRoot, workspaceId);
      if (consents === undefined || !permitsAnthropic(await consents.current(recordId))) {
        return reply
          .code(409)
          .send(
            apiError(
              "consent_required",
              "This step sends your project descriptions to Anthropic. Allow it first.",
            ),
          );
      }

      const model = projectNameModel();
      const price = catalogModelPricing(model);
      const routed = material.route({
        configuredModel: model,
        ...(price === undefined ? {} : { pricing: price }),
      });
      let spentUsd = 0;
      let called = false;
      // Logs the model, tokens and cost of the call, never a passage.
      const recording = {
        execute: async (modelRequest: Parameters<typeof routed.execute>[0]) => {
          called = true;
          const response = await routed.execute(modelRequest).catch((error: unknown) => {
            spentUsd += failedCallCostUsd(error);
            throw error;
          });
          const cost = response.cost.estimatedUsd ?? 0;
          spentUsd += cost;
          request.log.info(
            {
              workspaceId,
              profileId,
              model: response.modelId,
              inputTokens: response.usage.inputTokens,
              outputTokens: response.usage.outputTokens,
              costUsd: cost,
            },
            "project naming model call",
          );
          return response;
        },
      };
      try {
        const found = await findProjectNames(
          {
            executor: guardCallCost(recording, projectNamesMaxCostUsd) as never,
            model,
            dataPolicy: {
              allowTransmission: true,
              allowedCompanies: ["anthropic"],
              sensitiveData: true,
              sensitiveDataAcknowledged: true,
            },
            contextId: profileId,
          },
          profile.facts,
        );
        let suggested = 0;
        let alreadySuggested = 0;
        let pending = await store.countPending(workspaceId, profileId);
        const createdAt = now().toISOString();
        for (const proposal of found.proposals) {
          if (containsSecretLikeContent(`${proposal.name}\n${proposal.quote}`)) continue;
          const change: FactSuggestionChange = {
            kind: "add",
            category: "project",
            subjectId: proposal.subjectId,
            field: "name",
            value: proposal.name,
          };
          const dedupeKey = factSuggestionDedupeKey(change);
          if ((await store.holderOfKey(workspaceId, profileId, dedupeKey)) !== undefined) {
            alreadySuggested += 1;
            continue;
          }
          if (pending >= projectNamesPendingLimit) break;
          const suggestion: FactSuggestion = {
            schemaVersion: factSuggestionSchemaVersion,
            id: newSuggestionId(),
            profileId,
            baseVersionId: `version-${profile.version}`,
            change,
            quote: proposal.quote,
            speaker: "candidate",
            origin: { kind: "project-naming" },
            dedupeKey,
            status: "pending",
            createdAt,
          };
          await store.insert(workspaceId, suggestion);
          suggested += 1;
          pending += 1;
        }
        request.log.info(
          {
            workspaceId,
            profileId,
            profileVersion: profile.version,
            unnamedProjects: found.unnamed,
            readProjects: found.read,
            proposals: found.proposals.length,
            suggested,
            alreadySuggested,
            spentUsd,
          },
          "project names suggested",
        );
        return reply.send({
          profileVersion: profile.version,
          unnamedProjects: found.unnamed,
          readProjects: found.read,
          suggested,
          alreadySuggested,
          model: called ? { provider: model.company, model: model.modelId } : null,
          promptVersion: called ? projectNamePromptVersion : null,
          costUsd: spentUsd,
        });
      } catch (error) {
        if (error instanceof CallCostBudgetError) {
          request.log.info({ workspaceId, profileId, spentUsd }, "project naming capped");
          return reply
            .code(409)
            .send(
              apiError(
                "cost_cap_reached",
                "Naming these projects could pass the server's cost cap for one pass.",
              ),
            );
        }
        const failure = providerFailureOf(error);
        if (failure !== undefined) {
          request.log.warn(
            { workspaceId, profileId, ...failure, spentUsd },
            "project naming model failed",
          );
          return reply
            .code(502)
            .send(
              apiError(
                "project_naming_failed",
                "The answer could not be used. Nothing was changed; try again.",
              ),
            );
        }
        throw error;
      }
    },
  );
}
