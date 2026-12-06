import type { RunSnapshot } from "@draft-loop/orchestrator";
import { describe, expect, it } from "vitest";

import { runView } from "./views.js";

const at = "2026-12-06T00:00:00.000Z";

/** A synthetic run with only the fields the view reads. */
function snapshotWith(findings: readonly unknown[]): RunSnapshot {
  return {
    runId: "run-1",
    workspaceId: "workspace-1",
    state: "awaiting-approval",
    round: 2,
    currentStep: null,
    artifact: { id: "artifact-1" },
    findings,
    totalCostUsd: 0,
    executionHistory: [],
    approval: "pending",
    startedAt: at,
    updatedAt: at,
    lastError: null,
  } as unknown as RunSnapshot;
}

describe("run view finding counts (#3553)", () => {
  it("counts recorded, blocking and listed findings apart", () => {
    const view = runView(
      snapshotWith([
        { code: "dense-bullet-series", category: "quality", severity: "warning" },
        { code: "dense-bullet-series", category: "quality", severity: "warning" },
        { code: "dense-bullet-series", category: "quality", severity: "warning" },
        { code: "coverage-omitted-accomplishment", category: "coverage", severity: "error" },
      ]),
    );
    expect(view).toMatchObject({
      findingCount: 4,
      blockingFindingCount: 1,
      reviewFindingCount: 2,
    });
  });

  it("keeps a requirement's warnings and blocking findings as their own entries", () => {
    const view = runView(
      snapshotWith([
        { code: "uncovered-requirement", category: "coverage", severity: "warning" },
        { code: "uncovered-requirement", category: "coverage", severity: "warning" },
        { code: "wording", category: "quality", severity: "warning", requirementId: "r1" },
        { code: "wording", category: "quality", severity: "warning", requirementId: "r2" },
        { code: "fragment", category: "quality", severity: "error" },
        { code: "fragment", category: "quality", severity: "error" },
      ]),
    );
    expect(view).toMatchObject({
      findingCount: 6,
      blockingFindingCount: 2,
      reviewFindingCount: 6,
    });
  });
});
