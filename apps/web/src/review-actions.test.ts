import { ApiRequestError } from "@draft-loop/client-core/api-client";
import type { ReviewAction, ReviewScreenState } from "@draft-loop/ui/model";
import { describe, expect, it } from "vitest";
import { hostOver } from "./host-test-support.js";
import { createReview } from "./review-host.js";
import { syntheticRun } from "./test-fixtures.js";

const workspaceId = "owner";
const runId = "run-1";
const projected = { workspaceId, runId, state: "awaiting-approval" };
// The owner token's workspace reads as "Your workspace" in the screens' headings.
const shown = { ...projected, workspaceName: "Your workspace" };

function portOver(handlers: Parameters<typeof hostOver>[0]) {
  const { client, call, calls } = hostOver(handlers);
  const downloads: { bytes: Blob; fileName: string }[] = [];
  const { port } = createReview(client, call, {
    workspaceId,
    idempotencyKey: () => "review-key-01",
    download: (bytes, fileName) => downloads.push({ bytes, fileName }),
  });
  port.selectApplication("app-ledger");
  const dispatch = (action: ReviewAction, onRun = runId) =>
    port.dispatch({ workspaceId, runId: onRun } as ReviewScreenState, action);
  /** The refusal of an action the test expects to fail. */
  const refusal = (action: ReviewAction) =>
    dispatch(action).then(
      () => expect.unreachable("the action was not refused"),
      (error: unknown) => error,
    );
  return { dispatch, refusal, calls, downloads };
}

const reviewState = { "GET /v1/workspaces/{workspaceId}/review-state": () => projected };
const reload = {
  operation: "GET /v1/workspaces/{workspaceId}/review-state",
  input: { path: { workspaceId }, query: { applicationId: "app-ledger", runId } },
};

describe("the shared review screen's actions over HTTP", () => {
  it("words the refusal of an edit made while the run is still being reviewed", async () => {
    const { refusal } = portOver({
      ...reviewState,
      "PUT /v1/workspaces/{workspaceId}/runs/{runId}/edits/{blockId}": () => {
        throw new ApiRequestError(
          409,
          "review_closed",
          "Only a run awaiting approval takes review decisions.",
        );
      },
    });

    const result = await refusal({ type: "edit-block", blockId: "summary-1", text: "New text." });

    expect(result).toMatchObject({
      message:
        "This review moved on since the page was read, for example to the next Autopilot round, so this change was not saved. The page now shows where the review stands.",
    });
  });

  it("records a finding decision with its reason, then reads the run again", async () => {
    const { dispatch, calls } = portOver({
      ...reviewState,
      "PUT /v1/workspaces/{workspaceId}/runs/{runId}/findings/{findingId}/decision": () => ({}),
    });

    const result = await dispatch({
      type: "finding-decision",
      findingId: "run-1:finding:0:unsupported-claim",
      decision: "overridden",
      rationale: "The source covers it.",
    });

    expect(result).toEqual(shown);
    expect(calls).toEqual([
      {
        operation: "PUT /v1/workspaces/{workspaceId}/runs/{runId}/findings/{findingId}/decision",
        input: {
          path: { workspaceId, runId, findingId: "run-1:finding:0:unsupported-claim" },
          body: { decision: "overridden", rationale: "The source covers it." },
        },
      },
      reload,
    ]);
  });

  it("saves a block edit", async () => {
    const { dispatch, calls } = portOver({
      ...reviewState,
      "PUT /v1/workspaces/{workspaceId}/runs/{runId}/edits/{blockId}": () => ({}),
    });

    await dispatch({ type: "edit-block", blockId: "block-1", text: "Built tested services." });

    expect(calls[0]?.input).toEqual({
      path: { workspaceId, runId, blockId: "block-1" },
      body: { text: "Built tested services." },
    });
  });

  it("adds a line from an accomplishment, and takes it back", async () => {
    const { dispatch, calls } = portOver({
      ...reviewState,
      "PUT /v1/workspaces/{workspaceId}/runs/{runId}/additions/{additionId}": () => ({}),
      "DELETE /v1/workspaces/{workspaceId}/runs/{runId}/additions/{additionId}": () => ({}),
    });

    await dispatch({
      type: "add-line",
      additionId: "e-0123456789abcdef",
      profileId: "profile-1",
      entryId: "entry-1",
      afterBlockId: "block-1",
      text: "Ran the design review.",
    });
    expect(calls[0]).toMatchObject({
      operation: "PUT /v1/workspaces/{workspaceId}/runs/{runId}/additions/{additionId}",
      input: {
        path: { workspaceId, runId, additionId: "e-0123456789abcdef" },
        body: {
          profileId: "profile-1",
          entryId: "entry-1",
          afterBlockId: "block-1",
          text: "Ran the design review.",
        },
      },
    });

    await dispatch({ type: "remove-added-line", additionId: "e-0123456789abcdef" });
    expect(calls.find(({ operation }) => operation.startsWith("DELETE "))?.input).toEqual({
      path: { workspaceId, runId, additionId: "e-0123456789abcdef" },
    });
  });

  it("approves, and shows failing final checks rather than an error", async () => {
    let approvals = 0;
    const { dispatch, refusal, calls } = portOver({
      ...reviewState,
      "POST /v1/workspaces/{workspaceId}/runs/{runId}/approve": () => {
        approvals += 1;
        if (approvals === 1) {
          throw new ApiRequestError(409, "readiness_blocked", "The final CV checks fail.");
        }
        if (approvals === 2) {
          throw new ApiRequestError(
            409,
            "findings_unresolved",
            "Resolve, reject, or override blocking findings before approval.",
          );
        }
        return syntheticRun;
      },
    });

    const blocked = await dispatch({ type: "approve" });
    const unresolved = await refusal({ type: "approve" });
    const approved = await dispatch({
      type: "approve",
      readinessOverrideRationale: "The employer asked for two pages.",
    });

    expect(blocked).toEqual(shown);
    expect(unresolved).toMatchObject({
      message: "Resolve, reject, or override blocking findings before approval.",
    });
    expect(approved).toEqual(shown);
    expect(calls.at(-2)?.input).toEqual({
      path: { workspaceId, runId },
      body: { readinessOverrideRationale: "The employer asked for two pages." },
    });
  });

  it("shows edits that still fail the final checks as an error, since nothing was saved", async () => {
    const message =
      "Your edited draft still fails the final CV checks (missing-cv-header). Change the edits, or approve with an override reason.";
    const { refusal } = portOver({
      ...reviewState,
      "POST /v1/workspaces/{workspaceId}/runs/{runId}/approve": () => {
        throw new ApiRequestError(409, "edits_readiness_blocked", message);
      },
    });

    expect(await refusal({ type: "approve" })).toMatchObject({ message });
  });

  it("asks for another round with the person's direction, once per key", async () => {
    const { dispatch, calls } = portOver({
      ...reviewState,
      "POST /v1/workspaces/{workspaceId}/runs/{runId}/revision": () => syntheticRun,
    });

    await dispatch({ type: "request-revision", candidateDirection: "Lead with platform work." });

    expect(calls[0]?.input).toEqual({
      path: { workspaceId, runId },
      header: { "idempotency-key": "review-key-01" },
      body: { candidateDirection: "Lead with platform work." },
    });
  });

  it("pauses, resumes and stops the run", async () => {
    const { dispatch, calls } = portOver({
      ...reviewState,
      "POST /v1/workspaces/{workspaceId}/runs/{runId}/pause": () => syntheticRun,
      "POST /v1/workspaces/{workspaceId}/runs/{runId}/resume": () => syntheticRun,
      "POST /v1/workspaces/{workspaceId}/runs/{runId}/stop": () => syntheticRun,
    });

    for (const type of ["pause", "resume", "stop"] as const) {
      expect(await dispatch({ type })).toEqual(shown);
    }

    expect(calls.filter(({ operation }) => operation.startsWith("POST"))).toEqual([
      {
        operation: "POST /v1/workspaces/{workspaceId}/runs/{runId}/pause",
        input: { path: { workspaceId, runId } },
      },
      {
        operation: "POST /v1/workspaces/{workspaceId}/runs/{runId}/resume",
        input: { path: { workspaceId, runId }, header: { "idempotency-key": "review-key-01" } },
      },
      {
        operation: "POST /v1/workspaces/{workspaceId}/runs/{runId}/stop",
        input: { path: { workspaceId, runId } },
      },
    ]);
  });

  it("records nothing for a transmission acknowledgement, which the server's consent covers", async () => {
    const { dispatch, calls } = portOver(reviewState);

    const result = await dispatch({
      type: "acknowledge-provider-transmission",
      fingerprint: "a".repeat(64),
    });

    expect(result).toEqual(shown);
    expect(calls).toEqual([reload]);
  });

  it("exports each format, Modern unless another template is chosen, and downloads it under the service's name", async () => {
    const document = new Blob(["synthetic document"]);
    const { dispatch, calls, downloads } = portOver({
      ...reviewState,
      "POST /v1/workspaces/{workspaceId}/runs/{runId}/exports": ({ body }) => ({
        id: `export-${(body as { format: string }).format}`,
        runId,
        format: (body as { format: string }).format,
        mimeType: "application/octet-stream",
        createdAt: "2026-10-25T06:00:00.000Z",
        checksum: "c".repeat(64),
        sizeBytes: 18,
        fileName: `Example-Ledger-CV-2026-10-25.${(body as { format: string }).format === "markdown" ? "md" : (body as { format: string }).format}`,
      }),
      "GET /v1/workspaces/{workspaceId}/runs/{runId}/exports/{exportId}/content": () => document,
    });

    for (const action of [
      { type: "export" },
      { type: "export", format: "docx" },
      { type: "export", format: "pdf", template: "compact" },
    ] as const) {
      expect(await dispatch(action)).toEqual(shown);
    }

    const exports = calls.filter(({ operation }) => operation.endsWith("/exports"));
    expect(exports.map(({ input }) => input.body)).toEqual([
      { format: "markdown" },
      { format: "docx", templateId: "modern" },
      { format: "pdf", templateId: "compact" },
    ]);
    expect(exports.every(({ input }) => input.header !== undefined)).toBe(true);
    expect(downloads.map(({ fileName }) => fileName)).toEqual([
      "Example-Ledger-CV-2026-10-25.md",
      "Example-Ledger-CV-2026-10-25.docx",
      "Example-Ledger-CV-2026-10-25.pdf",
    ]);
    expect(downloads.every(({ bytes }) => bytes === document)).toBe(true);
    expect(calls.at(-1)).toEqual(reload);
  });

  it("downloads nothing when the export is refused", async () => {
    const { refusal, downloads } = portOver({
      ...reviewState,
      "POST /v1/workspaces/{workspaceId}/runs/{runId}/exports": () => {
        throw new ApiRequestError(
          409,
          "run_state_conflict",
          "Only an approved run can be exported.",
        );
      },
    });

    const refused = await refusal({ type: "export", format: "docx" });

    expect(refused).toMatchObject({ message: "Only an approved run can be exported." });
    expect(downloads).toEqual([]);
  });

  it("turns the workspace's autopilot on, then reads the run again (#1969)", async () => {
    const { dispatch, calls } = portOver({
      ...reviewState,
      "PUT /v1/workspaces/{workspaceId}/autopilot": () => ({}),
    });

    expect(await dispatch({ type: "set-autopilot", enabled: true })).toEqual(shown);

    expect(calls).toEqual([
      {
        operation: "PUT /v1/workspaces/{workspaceId}/autopilot",
        input: { path: { workspaceId }, body: { enabled: true } },
      },
      reload,
    ]);
  });

  it("turns autopilot off before the first run and reads the start state again", async () => {
    const { dispatch, calls } = portOver({
      ...reviewState,
      "PUT /v1/workspaces/{workspaceId}/autopilot": () => ({}),
    });

    await dispatch({ type: "set-autopilot", enabled: false }, "pending");

    expect(calls).toEqual([
      {
        operation: "PUT /v1/workspaces/{workspaceId}/autopilot",
        input: { path: { workspaceId }, body: { enabled: false } },
      },
      { ...reload, input: { path: { workspaceId }, query: { applicationId: "app-ledger" } } },
    ]);
  });

  it("refuses what the hosted service does not do yet, calling nothing", async () => {
    const { refusal, calls } = portOver(reviewState);

    const refused = await refusal({ type: "recover-round-limit" });

    expect(refused).toMatchObject({ code: "operation-failed" });
    expect(calls).toEqual([]);
  });

  it("saves many finding decisions in one request (#3680)", async () => {
    const { dispatch, calls } = portOver({
      ...reviewState,
      "PUT /v1/workspaces/{workspaceId}/runs/{runId}/findings/decisions": () => ({}),
    });

    await dispatch({ type: "finding-decisions", findingIds: ["f-1", "f-2"], decision: "deferred" });

    expect(calls[0]).toEqual({
      operation: "PUT /v1/workspaces/{workspaceId}/runs/{runId}/findings/decisions",
      input: {
        path: { workspaceId, runId },
        body: {
          decisions: [
            { findingId: "f-1", decision: "deferred" },
            { findingId: "f-2", decision: "deferred" },
          ],
        },
      },
    });
  });

  it("saves Leave it as it is on the run (#3687)", async () => {
    const { dispatch, calls } = portOver({
      ...reviewState,
      "POST /v1/workspaces/{workspaceId}/runs/{runId}/set-aside": () => ({}),
    });

    await dispatch({ type: "set-aside", aside: true });

    expect(calls[0]).toEqual({
      operation: "POST /v1/workspaces/{workspaceId}/runs/{runId}/set-aside",
      input: { path: { workspaceId, runId }, body: { aside: true } },
    });
  });

  it("brings back the run's last checked version, then reads the run again (#3690)", async () => {
    const { dispatch, calls } = portOver({
      ...reviewState,
      "POST /v1/workspaces/{workspaceId}/runs/{runId}/return-to-checked": () => ({}),
    });

    expect(await dispatch({ type: "recover-to-review" })).toEqual(shown);
    expect(calls).toEqual([
      {
        operation: "POST /v1/workspaces/{workspaceId}/runs/{runId}/return-to-checked",
        input: { path: { workspaceId, runId } },
      },
      reload,
    ]);
  });
});
