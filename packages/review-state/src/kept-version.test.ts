import type { RunSnapshot } from "@draft-loop/orchestrator";
import { describe, expect, it } from "vitest";

import { reviewState } from "./review-state.js";

const draft = (version: number) => ({
  schemaVersion: 1,
  id: `artifact-${version}`,
  version,
  parentVersionId: version === 1 ? null : `artifact-${version - 1}`,
  createdAt: "2026-12-23T10:00:00.000Z",
  language: "en",
  sections: [],
  claims: [],
  decisions: [],
});
const blocking = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    code: `fictional-${index}`,
    severity: "error",
    message: "A fictional finding.",
  }));
const checked = (round: number, count: number) => ({
  round,
  artifact: draft(round),
  findings: blocking(count),
  latestEvaluation: null,
  scoreHistory: [],
});

const snapshot = {
  schemaVersion: 1,
  runId: "run-1",
  workspaceId: "workspace-1",
  contextSnapshotId: "context-1",
  state: "awaiting-approval",
  currentStep: null,
  budget: { maxRounds: 2 },
  executionHistory: [],
  totalCostUsd: 0,
  approval: "pending",
  startedAt: "2026-12-23T10:00:00.000Z",
  updatedAt: "2026-12-23T10:10:00.000Z",
  lastError: null,
  ...checked(1, 1),
  checkedVersion: checked(1, 1),
  passedOver: { ...checked(2, 3), keptRound: 1, usedRound: 2 },
} as unknown as RunSnapshot;

function view(run: RunSnapshot) {
  return reviewState(
    {
      id: "workspace-1",
      root: "/fictional/workspace",
      author: { company: "anthropic", model: "fictional-author" },
      critic: { company: "openai", model: "fictional-critic" },
    } as never,
    run,
    null,
    { decisions: {}, rationales: {}, edits: {}, history: [] },
    null,
    {} as never,
    { required: false, acknowledged: false, acknowledgedAt: null } as never,
  );
}

describe("a review that kept an earlier version (#4007)", () => {
  it("shows the kept version, the one set aside, and the rounds it used", () => {
    expect(view(snapshot)).toMatchObject({
      round: 2,
      artifact: { version: 1 },
      previousArtifact: { version: 2 },
      checkedVersion: 1,
      keptVersion: {
        version: 1,
        blockingFindings: 1,
        passedOverVersion: 2,
        passedOverBlockingFindings: 3,
      },
      revisionBlocked: "rounds",
    });
  });

  it("drops the note once a new revision of the kept version starts", () => {
    const revising = { ...snapshot, state: "revising", currentStep: "revision", round: 3 };
    expect(view(revising as RunSnapshot)).toMatchObject({ round: 3, keptVersion: null });
  });
});
