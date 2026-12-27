import type { ApiSchemas } from "@draft-loop/client-core/api-client";
import { describe, expect, it } from "vitest";

import { createApplications } from "./applications-host.js";
import { hostOver } from "./host-test-support.js";
import { defaultApplication, ledgerApplication } from "./test-fixtures.js";

const workspaceId = "owner";
const listed = () => ({ applications: [defaultApplication, ledgerApplication] });

function applicationsOver(handlers: Parameters<typeof hostOver>[0]) {
  const { client, call, calls } = hostOver(handlers);
  return { port: createApplications(client, call), calls };
}

describe("the workspace's applications", () => {
  it("lists applications with run counts, the newest run and the chosen run's number", async () => {
    const { port } = applicationsOver({ "GET /v1/workspaces/{workspaceId}/applications": listed });

    const applications = await port.listApplications(workspaceId);

    expect(applications[1]).toMatchObject({
      id: "app-ledger",
      runCount: 2,
      briefCount: 2,
      exportCount: 1,
      latestRunId: "run-2",
      chosenRun: { runId: "run-1", runNumber: 1 },
      jobSourceKind: "pasted-text",
    });
    expect(applications[0]).not.toHaveProperty("chosenRun");
    expect(applications[1]).not.toHaveProperty("latestRunEnded");
  });

  it("marks an application whose newest run stopped, so Home points to a new review", async () => {
    const stopped = {
      ...ledgerApplication,
      runs: ledgerApplication.runs.map((run) =>
        run.id === "run-2" ? { ...run, state: "stopped" } : run,
      ),
    };
    const { port } = applicationsOver({
      "GET /v1/workspaces/{workspaceId}/applications": () => ({ applications: [stopped] }),
    });

    const applications = await port.listApplications(workspaceId);

    expect(applications[0]).toMatchObject({ latestRunEnded: true });
  });

  it("creates an application from pasted text, or from a job page address with its approval", async () => {
    const { port, calls } = applicationsOver({
      "GET /v1/workspaces/{workspaceId}/applications": listed,
      "POST /v1/workspaces/{workspaceId}/applications": () => ledgerApplication,
    });

    const created = await port.createApplication(
      workspaceId,
      "Example Ledger",
      "Platform Engineer",
    );
    const address = await port.createApplication(workspaceId, "Example", {
      url: "https://jobs.example.test/1",
    });

    expect(created).toMatchObject({ id: "app-ledger" });
    // The address is first looked up among the kept applications, then created.
    expect(calls.map(({ operation }) => operation)).toEqual([
      "POST /v1/workspaces/{workspaceId}/applications",
      "GET /v1/workspaces/{workspaceId}/applications",
      "POST /v1/workspaces/{workspaceId}/applications",
    ]);
    expect(calls[0]?.input).toMatchObject({
      body: { name: "Example Ledger", jobText: "Platform Engineer" },
    });
    expect(address).toMatchObject({ id: "app-ledger" });
    expect(calls[2]?.input).toMatchObject({
      body: { name: "Example", jobUrl: "https://jobs.example.test/1", jobUrlApproved: true },
    });
  });

  it("opens the application already kept for the same job page instead of creating one (#2942)", async () => {
    const kept: ApiSchemas["Application"] = {
      ...ledgerApplication,
      id: "app-kept",
      jobSourceKind: "approved-url",
      briefs: [],
      runs: [],
      chosenRunId: null,
    };
    const archived = { ...kept, id: "app-archived", archivedAt: "2026-11-01T00:00:00Z" };
    const { port, calls } = applicationsOver({
      "GET /v1/workspaces/{workspaceId}/applications": () => ({
        applications: [defaultApplication, ledgerApplication, archived, kept],
      }),
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job": () => ({
        origin: "url",
        text: null,
        url: "https://Jobs.example.test/1/",
      }),
      "POST /v1/workspaces/{workspaceId}/applications": () => ledgerApplication,
    });

    const again = await port.createApplication(workspaceId, "Example again", {
      url: "https://jobs.example.test/1#apply",
    });
    const other = await port.createApplication(workspaceId, "Another", {
      url: "https://jobs.example.test/2",
    });

    expect(again).toMatchObject({ id: "app-kept" });
    expect(other).toMatchObject({ id: "app-ledger" });
    // Only the kept page's job is read: pasted-text and archived applications are skipped.
    const jobReads = calls.filter(({ operation }) => operation.endsWith("/job"));
    expect(jobReads.map(({ input }) => input.path)).toEqual([
      { workspaceId, applicationId: "app-kept" },
      { workspaceId, applicationId: "app-kept" },
    ]);
    expect(calls.filter(({ operation }) => operation.startsWith("POST"))).toHaveLength(1);
  });

  it("creates an application from an attached job file, sent as raw bytes with its type", async () => {
    const { port, calls } = applicationsOver({
      "POST /v1/workspaces/{workspaceId}/applications/from-file": () => ledgerApplication,
    });
    const bytes = new TextEncoder().encode("Platform Engineer");

    const created = await port.createApplication(workspaceId, "Example Ledger", {
      file: { name: "role.md", mediaType: "text/markdown", bytes },
    });

    expect(created).toMatchObject({ id: "app-ledger" });
    expect(calls).toHaveLength(1);
    const input = calls[0]?.input as { query: unknown; body: Blob; contentType: string };
    expect(input.query).toEqual({ name: "Example Ledger", fileName: "role.md" });
    expect(input.contentType).toBe("text/markdown");
    expect(new Uint8Array(await input.body.arrayBuffer())).toEqual(bytes);
  });

  it("refuses an attached file it cannot read, sending nothing", async () => {
    const { port, calls } = applicationsOver({});

    await expect(
      port.createApplication(workspaceId, "Example", {
        file: { name: "role.png", mediaType: "image/png" as never, bytes: new Uint8Array() },
      }),
    ).rejects.toThrow("Attach a PDF, DOCX, Markdown or plain text file.");
    expect(calls).toEqual([]);
  });

  it("renames, archives, and sets the models and language through the application routes", async () => {
    const { port, calls } = applicationsOver({
      "PATCH /v1/workspaces/{workspaceId}/applications/{applicationId}": () => ledgerApplication,
      "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/models": () =>
        ledgerApplication,
      "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/language": () =>
        ledgerApplication,
    });
    const pair = {
      author: { id: "author", version: 1, effort: "high" },
      critic: { id: "critic", version: 2 },
    } as const;

    await port.renameApplication(workspaceId, "app-ledger", "Ledger");
    await port.archiveApplication(workspaceId, "app-ledger", true);
    await port.setApplicationModels(workspaceId, "app-ledger", null);
    await port.setApplicationModels(workspaceId, "app-ledger", pair);
    await port.setApplicationLanguage(workspaceId, "app-ledger", "fr");

    expect(calls.map(({ input }) => input.body)).toEqual([
      { name: "Ledger" },
      { archived: true },
      { modelProfiles: null },
      { modelProfiles: pair },
      { language: "fr" },
    ]);
  });
});
