import {
  type ApiClient,
  ApiRequestError,
  type ApiSchemas,
} from "@draft-loop/client-core/api-client";
import { deriveModelLineage } from "@draft-loop/domain";
import type { ReviewScreenState } from "@draft-loop/ui/model";
import type { WorkspaceSetupCapabilities } from "@draft-loop/ui/native";
import { t } from "@lingui/core/macro";

import { refuse } from "./bridge-refusal.js";
import type { HostCall } from "./host-call.js";

/** The policy's text and identity, without the dates the editor does not show. */
const policy = (
  workspaceId: string,
  { content, version, checksum }: ApiSchemas["WritingPolicy"],
) => ({ workspaceId, content, version, checksum, isDefaultTemplate: false });

const hostedCompany = (company: string): "anthropic" | "openai" | "local" =>
  company === "anthropic" || company === "openai" || company === "local"
    ? company
    : refuse(t`This service runs Anthropic, OpenAI and its own local models only.`);

/** The workspace's models and writing policy. A saved change answers with the review reloaded. */
export function createWorkspaceSettings(
  client: ApiClient,
  call: HostCall,
  loadReview: () => Promise<ReviewScreenState>,
): Required<WorkspaceSetupCapabilities> {
  return {
    configureModels: async (workspaceId, selection) => {
      await call("workspace.configure-models", () => {
        if (selection.localEndpoint !== undefined) {
          return refuse(
            t`Local models run on this service's own endpoint; leave the address empty.`,
          );
        }
        if (selection.authorLineage !== undefined || selection.criticLineage !== undefined) {
          return refuse(t`The hosted service derives each model's lineage itself.`);
        }
        const { independenceOverrideRationale } = selection;
        return client.call("PATCH /v1/workspaces/{workspaceId}/models", {
          path: { workspaceId },
          body: {
            author: {
              company: hostedCompany(selection.authorCompany),
              model: selection.authorModel,
            },
            critic: {
              company: hostedCompany(selection.criticCompany),
              model: selection.criticModel,
            },
            ...(independenceOverrideRationale === undefined
              ? {}
              : { independenceOverrideRationale }),
          },
        });
      });
      return loadReview();
    },
    readWritingPolicy: (workspaceId, checksum) =>
      call("writing-policy.read", async () => {
        if (checksum !== undefined) {
          // An exact version from the history: a missing one is an error, never the template.
          return policy(
            workspaceId,
            await client.call(
              "GET /v1/workspaces/{workspaceId}/writing-policy/versions/{checksum}",
              { path: { workspaceId, checksum } },
            ),
          );
        }
        try {
          return policy(
            workspaceId,
            await client.call("GET /v1/workspaces/{workspaceId}/writing-policy", {
              path: { workspaceId },
            }),
          );
        } catch (error) {
          if (!(error instanceof ApiRequestError) || error.status !== 404) throw error;
        }
        // Nothing saved yet: the editor starts from the template, and reading it saves nothing.
        const { content } = await client.call("GET /v1/writing-policy-template", {});
        return { workspaceId, content, version: null, checksum: null, isDefaultTemplate: true };
      }),
    saveWritingPolicy: async (workspaceId, content) => {
      await call("writing-policy.save", () =>
        client.call("PUT /v1/workspaces/{workspaceId}/writing-policy", {
          path: { workspaceId },
          body: { content },
        }),
      );
      return loadReview();
    },
    listModels: (provider) =>
      call("models.list", async () => {
        const company = hostedCompany(provider);
        const catalog = await client.call("GET /v1/model-catalog", {});
        // Local models are the ones the deployment declares on its own endpoint.
        const ids =
          company === "local"
            ? catalog.localModels
            : catalog.models.filter((each) => each.company === company).map(({ model }) => model);
        return {
          provider,
          models: [...new Set(ids)].map((id) => ({ id })),
          truncated: false,
          source: "live",
          retrievedAt: new Date().toISOString(),
        };
      }),
    previewIndependence: (author, critic) =>
      call("models.preview-independence", async () => {
        const authorLineage = deriveModelLineage(author);
        const criticLineage = deriveModelLineage(critic);
        return { authorLineage, criticLineage, lineagesDistinct: authorLineage !== criticLineage };
      }),
    getModelProfileSupport: (workspaceId) =>
      call("models.profile-support", async () => {
        const catalog = await client.call("GET /v1/model-catalog", {});
        return {
          workspaceId,
          // The hosted service reaches both companies with its own keys, never a person's session.
          authModes: { anthropic: "api-key", openai: "api-key" },
          profiles: catalog.models.map(({ id, version }) => ({ id, version, supported: true })),
          presetIds: catalog.presets.map(({ id }) => id),
        };
      }),
  };
}
