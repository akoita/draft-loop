import type { ApiClient, ApiInput, ApiSchemas } from "@draft-loop/client-core/api-client";
import type { OpportunityCreateSource } from "@draft-loop/ui/bridge";
import type { HostOpportunityCapabilities } from "@draft-loop/ui/native";
import {
  projectLatestOpportunity,
  projectOpportunityRecord,
} from "@draft-loop/ui/opportunity-projection";
import { t } from "@lingui/core/macro";

import { applicationFor } from "./applications-host.js";
import { refuse } from "./bridge-refusal.js";
import type { HostCall } from "./host-call.js";

type ApiSource =
  ApiInput<"POST /v1/workspaces/{workspaceId}/opportunities">["body"]["sources"][number];
type Brief = ApiSchemas["Application"]["briefs"][number];

type OpportunitiesHost = Required<
  Omit<
    HostOpportunityCapabilities,
    "getApplicationJob" | "saveApplicationJobCopy" | "replaceApplicationJob"
  >
>;

/** The job requirements of the application on screen, over the opportunity routes. */
export function createOpportunities(
  client: ApiClient,
  call: HostCall,
  workspaceId: string,
  openedApplication: () => string | undefined,
): OpportunitiesHost {
  const project = (record: unknown) => projectOpportunityRecord(workspaceId, record, refuse);
  const brief = (briefId: string, version?: number) =>
    client.call("GET /v1/workspaces/{workspaceId}/opportunities/{briefId}", {
      path: { workspaceId, briefId },
      ...(version === undefined ? {} : { query: { version } }),
    });

  /**
   * A source as the API takes it. A job page comes only as the application's own job, under the
   * approval kept with it, never as an address named here.
   */
  const apiSource = async (source: OpportunityCreateSource): Promise<ApiSource> => {
    if (source.kind === "pasted-content" || source.kind === "candidate-input") {
      return source as ApiSource;
    }
    const application = await applicationFor(client, workspaceId, openedApplication());
    const job = await client.call(
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job",
      { path: { workspaceId, applicationId: application.id } },
    );
    const captured = source.capturedAt === undefined ? {} : { capturedAt: source.capturedAt };
    // A job page the person pasted, because the service could not read it, is read as pasted
    // text: fetching the page again would fail the same way.
    const pasted = job.copySource === "pasted" && job.text !== null;
    if (job.origin === "url" && job.url !== null && !pasted) {
      return {
        id: source.id,
        kind: "approved-url",
        classification: "job-posting",
        url: job.url,
        approved: true,
        ...captured,
      };
    }
    return {
      id: source.id,
      kind: "pasted-content",
      classification: source.classification,
      content: job.text ?? refuse(t`Paste this application's job description first.`),
      ...captured,
    };
  };

  return {
    createOpportunity: ({ sources }) =>
      call("opportunity.create", async () => {
        const applicationId = openedApplication();
        const taken: ApiSource[] = [];
        for (const source of sources) taken.push(await apiSource(source));
        return project(
          await client.call("POST /v1/workspaces/{workspaceId}/opportunities", {
            path: { workspaceId },
            body: { sources: taken, ...(applicationId === undefined ? {} : { applicationId }) },
          }),
        );
      }),
    getOpportunity: (briefId, version) =>
      call("opportunity.get", async () => project(await brief(briefId, version))),
    listOpportunityVersions: (briefId) =>
      call("opportunity.list", async () => {
        const { versions } = await client.call(
          "GET /v1/workspaces/{workspaceId}/opportunities/{briefId}/versions",
          { path: { workspaceId, briefId } },
        );
        // The list carries each version's dates only, so each version is read for its record.
        const records = await Promise.all(versions.map(({ version }) => brief(briefId, version)));
        return { workspaceId, briefId, versions: records.map(project) };
      }),
    getLatestOpportunity: () =>
      call("opportunity.latest", async () => {
        const { briefs } = await applicationFor(client, workspaceId, openedApplication());
        const newest = briefs.reduce<Brief | undefined>(
          (latest, candidate) =>
            latest === undefined || Date.parse(candidate.createdAt) >= Date.parse(latest.createdAt)
              ? candidate
              : latest,
          undefined,
        );
        return newest === undefined
          ? null
          : projectLatestOpportunity(workspaceId, await brief(newest.briefId));
      }),
    editOpportunity: ({ briefId, expectedVersion, patch }) =>
      call("opportunity.edit", async () => {
        type Body = ApiInput<"PATCH /v1/workspaces/{workspaceId}/opportunities/{briefId}">["body"];
        return project(
          await client.call("PATCH /v1/workspaces/{workspaceId}/opportunities/{briefId}", {
            path: { workspaceId, briefId },
            body: { expectedVersion, patch: patch as Body["patch"] },
          }),
        );
      }),
    reviewOpportunity: (briefId, expectedVersion) =>
      call("opportunity.review", async () =>
        project(
          await client.call("POST /v1/workspaces/{workspaceId}/opportunities/{briefId}/review", {
            path: { workspaceId, briefId },
            body: { expectedVersion },
          }),
        ),
      ),
  };
}
