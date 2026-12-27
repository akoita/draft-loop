import { ApiRequestError, type ApiSchemas } from "@draft-loop/client-core/api-client";
import type { ReviewScreenState } from "@draft-loop/ui/model";
import { describe, expect, it } from "vitest";

import { hostOver } from "./host-test-support.js";
import { createReview } from "./review-host.js";
import { defaultApplication, ledgerApplication, syntheticRun } from "./test-fixtures.js";

const reviewState = "GET /v1/workspaces/{workspaceId}/review-state";
const startRun = "POST /v1/workspaces/{workspaceId}/runs";
const brief = (briefId: string, latestVersion: number, createdAt: string) => ({
  briefId,
  latestVersion,
  status: "reviewed" as const,
  createdAt,
});
const reviewed: ApiSchemas["Application"] = {
  ...ledgerApplication,
  briefs: [
    brief("brief-old", 1, "2026-10-23T00:00:00Z"),
    brief("brief-1", 3, "2026-10-23T02:00:00Z"),
  ],
};
/** The review on screen as the screens hand it back with an action. */
const shown = (workspaceId = "owner", runId = "pending") =>
  ({ workspaceId, runId }) as ReviewScreenState;

function reviewOver(
  handlers: Parameters<typeof hostOver>[0] = {},
  options: { readonly workspaceId?: string; readonly workspaceName?: () => string } = {},
) {
  const { client, call, download, calls } = hostOver({
    [reviewState]: () => ({ runId: "run-3", state: "drafting" }),
    "GET /v1/workspaces/{workspaceId}/applications/{applicationId}": () => reviewed,
    [startRun]: () => syntheticRun,
    ...handlers,
  });
  const { port, openedApplication } = createReview(client, call, {
    workspaceId: "owner",
    idempotencyKey: () => "run-key-0001",
    download,
    ...options,
  });
  /** What the last read of the review asked for. */
  const lastRead = () => {
    const last = calls.at(-1);
    expect(last?.operation).toBe(reviewState);
    return last?.input.query;
  };
  return { port, openedApplication, calls, lastRead };
}

describe("the review on screen", () => {
  it("reads the owner's workspace in words and a record by the name the shell gives it (#3197)", async () => {
    let name = "My job search";
    const record = reviewOver({}, { workspaceId: "record-1", workspaceName: () => name });

    expect(await reviewOver().port.load()).toMatchObject({ workspaceName: "Your workspace" });
    expect(await record.port.load()).toMatchObject({ workspaceName: "My job search" });
    name = "Product roles 2026";
    expect(await record.port.load()).toMatchObject({ workspaceName: "Product roles 2026" });
    expect(record.calls[0]?.input.path).toEqual({ workspaceId: "record-1" });
  });

  it("covers the whole workspace until an application is opened", async () => {
    const { port, openedApplication, lastRead } = reviewOver();
    await port.load();
    expect(lastRead()).toEqual({});
    port.selectApplication("app-1");
    await port.load();
    expect(lastRead()).toEqual({ applicationId: "app-1" });
    expect(openedApplication()).toBe("app-1");
    port.selectApplication(null);
    await port.load();
    expect(lastRead()).toEqual({});
    expect(openedApplication()).toBeUndefined();
  });

  it("stays on the run opened until the latest one is opened again", async () => {
    const { port, lastRead } = reviewOver();
    port.selectApplication("app-1", "run-chosen");
    await port.load();
    expect(lastRead()).toEqual({ applicationId: "app-1", runId: "run-chosen" });
    await port.openRun("run-a");
    await port.load();
    expect(lastRead()).toEqual({ applicationId: "app-1", runId: "run-a" });
    await port.openRun(null);
    expect(lastRead()).toEqual({ applicationId: "app-1" });
  });

  it("returns to the latest run when the application changes or a review starts", async () => {
    const { port, lastRead } = reviewOver();
    port.selectApplication("app-1");
    await port.openRun("run-a");
    port.selectApplication("app-ledger");
    await port.load();
    expect(lastRead()).toEqual({ applicationId: "app-ledger" });

    await port.openRun("run-c");
    await port.dispatch(shown(), { type: "start" });
    await port.load();
    expect(lastRead()).toEqual({ applicationId: "app-ledger" });
  });

  it("drops a run the API refuses to open", async () => {
    const { port, lastRead } = reviewOver({
      [reviewState]: ({ query }) => {
        if ((query as { runId?: string }).runId === undefined) return {};
        throw new ApiRequestError(404, "not_found", "That run is not in this application.");
      },
    });
    port.selectApplication("app-1");
    await expect(port.openRun("run-foreign")).rejects.toMatchObject({
      code: "not-found",
      message: "That run is not in this application.",
    });
    await port.load();
    expect(lastRead()).toEqual({ applicationId: "app-1" });
  });

  it("reads a run for comparison without leaving the open one", async () => {
    const { port, lastRead } = reviewOver();
    port.selectApplication("app-1");
    await port.loadRunForComparison("run-earlier");
    expect(lastRead()).toEqual({ applicationId: "app-1", runId: "run-earlier" });
    await port.load();
    expect(lastRead()).toEqual({ applicationId: "app-1" });
  });

  it("records the chosen run with its reason, then opens it", async () => {
    const { port, calls, lastRead } = reviewOver({
      "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/chosen-run": () =>
        ledgerApplication,
    });
    await expect(port.chooseRun("owner", "run-1", null)).rejects.toThrow("Open an application");
    port.selectApplication("app-1");
    await port.chooseRun("owner", "run-1", "Tighter summary");
    expect(calls[0]?.input).toEqual({
      path: { workspaceId: "owner", applicationId: "app-1" },
      body: { runId: "run-1", reason: "Tighter summary" },
    });
    expect(lastRead()).toEqual({ applicationId: "app-1", runId: "run-1" });
  });
});

describe("starting a review", () => {
  it("runs the newest reviewed requirements, then reads the new run", async () => {
    const { port, calls, lastRead } = reviewOver();
    port.selectApplication("app-ledger");
    await port.dispatch(shown(), {
      type: "start",
      candidateProfile: { profileId: "career", version: 2 },
    });
    expect(calls[1]).toEqual({
      operation: startRun,
      input: {
        path: { workspaceId: "owner" },
        header: { "idempotency-key": "run-key-0001" },
        body: {
          applicationId: "app-ledger",
          opportunityBrief: { briefId: "brief-1", version: 3 },
          candidateProfile: { profileId: "career", version: 2 },
        },
      },
    });
    expect(lastRead()).toEqual({ applicationId: "app-ledger" });
  });

  it("uses the default application when none is open", async () => {
    const { port, calls } = reviewOver({
      "GET /v1/workspaces/{workspaceId}/applications": () => ({
        applications: [ledgerApplication, { ...defaultApplication, briefs: reviewed.briefs }],
      }),
    });
    await port.dispatch(shown(), { type: "start" });
    expect(calls[1]?.input.body).toMatchObject({ applicationId: "default" });
  });

  it("turns autopilot on first for the simple path", async () => {
    const { port, calls } = reviewOver({
      "PUT /v1/workspaces/{workspaceId}/autopilot": () => ({ enabled: true }),
    });
    port.selectApplication("app-ledger");
    await port.dispatch(shown(), { type: "start", autopilot: true });
    expect(calls.map(({ operation }) => operation).slice(1, 3)).toEqual([
      "PUT /v1/workspaces/{workspaceId}/autopilot",
      startRun,
    ]);
  });

  it("is refused without reviewed requirements", async () => {
    const { port, calls } = reviewOver({
      "GET /v1/workspaces/{workspaceId}/applications/{applicationId}": () => ledgerApplication,
    });
    port.selectApplication("app-ledger");
    await expect(port.dispatch(shown(), { type: "start" })).rejects.toThrow(
      "Review this application's requirements first.",
    );
    expect(calls).toHaveLength(1);
  });
});
