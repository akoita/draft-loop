import type { ApiSchemas } from "@draft-loop/client-core/api-client";
import { describe, expect, it } from "vitest";

import { hostOver } from "./host-test-support.js";
import { createOpportunities } from "./opportunities-host.js";
import { defaultApplication, ledgerApplication, syntheticBrief } from "./test-fixtures.js";

const workspaceId = "owner";
const opportunity: ApiSchemas["Opportunity"] = {
  workspaceId,
  checksum: "a".repeat(64),
  brief: syntheticBrief as ApiSchemas["Opportunity"]["brief"],
};
const ownJob = {
  id: "job",
  kind: "workspace-job-description",
  classification: "job-posting",
} as const;

function opportunitiesOver(handlers: Parameters<typeof hostOver>[0], opened?: string) {
  const { client, call, calls } = hostOver({
    "GET /v1/workspaces/{workspaceId}/applications/{applicationId}": ({ path }) =>
      (path as { applicationId: string }).applicationId === "app-ledger"
        ? ledgerApplication
        : defaultApplication,
    "POST /v1/workspaces/{workspaceId}/opportunities": () => opportunity,
    ...handlers,
  });
  const port = createOpportunities(client, call, workspaceId, () => opened);
  const createdFrom = () =>
    calls.find(({ operation }) => operation === "POST /v1/workspaces/{workspaceId}/opportunities")
      ?.input.body;
  return { port, calls, createdFrom };
}

describe("the job requirements on screen", () => {
  it("are extracted from the application's job page by its kept approval", async () => {
    const { port, createdFrom } = opportunitiesOver(
      {
        "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job": () => ({
          origin: "url",
          text: null,
          url: "https://jobs.example.test/1",
        }),
      },
      "app-ledger",
    );

    await port.createOpportunity({ sources: [ownJob] });

    expect(createdFrom()).toEqual({
      applicationId: "app-ledger",
      sources: [
        {
          id: "job",
          kind: "approved-url",
          classification: "job-posting",
          url: "https://jobs.example.test/1",
          approved: true,
        },
      ],
    });
  });

  it("are extracted from the text the person pasted for a job page, without fetching it again", async () => {
    const { port, createdFrom } = opportunitiesOver(
      {
        "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job": () => ({
          origin: "url",
          text: "Senior engineer. Build the exchange core.",
          url: "https://jobs.example.test/1",
          copySource: "pasted",
        }),
      },
      "app-ledger",
    );

    await port.createOpportunity({ sources: [ownJob] });

    expect(createdFrom()).toMatchObject({
      sources: [
        { id: "job", kind: "pasted-content", content: "Senior engineer. Build the exchange core." },
      ],
    });
  });

  it("are created, listed, edited and reviewed as projected records", async () => {
    const { port, calls, createdFrom } = opportunitiesOver(
      {
        "GET /v1/workspaces/{workspaceId}/opportunities/{briefId}": ({ query }) => {
          const { version } = query as { version: number };
          const priorVersion = version === 1 ? null : version - 1;
          return { ...opportunity, brief: { ...opportunity.brief, version, priorVersion } };
        },
        "GET /v1/workspaces/{workspaceId}/opportunities/{briefId}/versions": () => ({
          versions: [{ version: 1 }, { version: 2 }],
        }),
        "PATCH /v1/workspaces/{workspaceId}/opportunities/{briefId}": () => opportunity,
        "POST /v1/workspaces/{workspaceId}/opportunities/{briefId}/review": () => opportunity,
      },
      "app-ledger",
    );
    const source = {
      id: "job-posting",
      kind: "pasted-content",
      classification: "job-posting",
      content: "Platform Engineer at Example Ledger",
    } as const;

    expect(await port.createOpportunity({ sources: [source] })).toMatchObject({
      workspaceId,
      briefId: "brief-1",
      version: 2,
      checksum: "a".repeat(64),
      role: { value: "Platform Engineer", sourceIds: ["job-posting"] },
      requirements: [{ id: "req-1", priority: "critical" }],
    });
    expect(createdFrom()).toEqual({ sources: [source], applicationId: "app-ledger" });
    const { versions } = await port.listOpportunityVersions("brief-1");
    expect(versions.map(({ version }) => version)).toEqual([1, 2]);

    const patch = { candidateEmployer: "Example Ledger" };
    await port.editOpportunity({ briefId: "brief-1", expectedVersion: 2, patch });
    await port.reviewOpportunity("brief-1", 2);
    expect(calls.slice(-2).map(({ input }) => input.body)).toEqual([
      { expectedVersion: 2, patch },
      { expectedVersion: 2 },
    ]);
  });

  it("are summarized from the application's newest brief, or none before the first", async () => {
    const handlers = {
      "GET /v1/workspaces/{workspaceId}/opportunities/{briefId}": () => ({
        ...opportunity,
        extraction: "pending",
      }),
    };
    const { port, calls } = opportunitiesOver(handlers, "app-ledger");

    expect(await port.getLatestOpportunity()).toEqual({
      workspaceId,
      briefId: "brief-1",
      version: 2,
      status: "draft",
      requirementCount: 1,
      criticalCount: 1,
      responsibilityCount: 1,
      extraction: "pending",
    });
    expect(calls[1]?.input).toMatchObject({ path: { briefId: "brief-1" } });
    expect(await opportunitiesOver(handlers, "default").port.getLatestOpportunity()).toBeNull();
  });
});
