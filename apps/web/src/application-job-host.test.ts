import { describe, expect, it } from "vitest";

import { createApplicationJob } from "./application-job-host.js";
import { hostOver } from "./host-test-support.js";
import { defaultApplication, ledgerApplication } from "./test-fixtures.js";

const workspaceId = "owner";
const job = {
  origin: "pasted-text",
  text: "Platform Engineer",
  url: null,
  savedAt: null,
  copySource: null,
  earlier: null,
};

function jobOver(handlers: Parameters<typeof hostOver>[0], opened?: string) {
  const { client, call, calls } = hostOver({
    "GET /v1/workspaces/{workspaceId}/applications": () => ({
      applications: [defaultApplication, ledgerApplication],
    }),
    "GET /v1/workspaces/{workspaceId}/applications/{applicationId}": () => ledgerApplication,
    ...handlers,
  });
  return { port: createApplicationJob(client, call, workspaceId, () => opened), calls };
}

describe("the job description on screen", () => {
  it("is the opened application's, or the default one's when none is open", async () => {
    const handlers = {
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job": () => job,
    };
    const unopened = jobOver(handlers);
    const opened = jobOver(handlers, "app-ledger");

    expect(await unopened.port.getApplicationJob()).toEqual({
      workspaceId,
      ...job,
      truncated: false,
    });
    await opened.port.getApplicationJob();

    expect(unopened.calls[1]?.input).toMatchObject({ path: { applicationId: "default" } });
    expect(opened.calls[1]?.input).toMatchObject({ path: { applicationId: "app-ledger" } });
  });

  it("saves a pasted copy of the job page", async () => {
    const saved = {
      ...job,
      origin: "url",
      url: "https://jobs.example.test/1",
      copySource: "pasted",
    };
    const { port, calls } = jobOver({
      "POST /v1/workspaces/{workspaceId}/applications/{applicationId}/job/copy": () => saved,
    });

    expect(await port.saveApplicationJobCopy("Platform Engineer")).toEqual({
      workspaceId,
      ...saved,
      truncated: false,
    });
    expect(calls[1]?.input).toMatchObject({
      path: { applicationId: "default" },
      body: { text: "Platform Engineer" },
    });
  });

  it("is replaced with edited text, an approved address or a file", async () => {
    const { port, calls } = jobOver({
      "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/job": () => job,
      "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/job/from-file": () => job,
    });

    await port.replaceApplicationJob("Platform Engineer, edited");
    await port.replaceApplicationJob({ url: "https://jobs.example.test/2" });
    await port.replaceApplicationJob({
      file: { name: "job.md", mediaType: "text/markdown", bytes: new Uint8Array([35, 32, 74]) },
    });

    const puts = calls.filter((call) => call.operation.startsWith("PUT"));
    expect(puts.map((call) => call.input)).toMatchObject([
      { path: { applicationId: "default" }, body: { jobText: "Platform Engineer, edited" } },
      { body: { jobUrl: "https://jobs.example.test/2", jobUrlApproved: true } },
      { query: { fileName: "job.md" }, contentType: "text/markdown" },
    ]);
  });
});
