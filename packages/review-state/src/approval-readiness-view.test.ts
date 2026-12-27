import type { ApplicationReadinessStoppingDecision } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { approvalReadinessView } from "./approval-readiness-view.js";

const artifact = { id: "artifact-1", version: 2 };

/** The recorded fields the view reads, on an otherwise empty decision. */
function decision(
  overrides: Partial<
    Pick<ApplicationReadinessStoppingDecision, "applicationReady" | "blockers">
  > = {},
): ApplicationReadinessStoppingDecision {
  return {
    artifact,
    applicationReady: false,
    stopReason: "max-rounds",
    blockers: [{ code: "unmet-rubric-threshold", dimension: "relevance" }],
    report: {
      evaluation: {
        thresholdResults: [{ dimension: "relevance", score: 0, threshold: 0.8, meets: false }],
      },
      privateRationale: "must stay on the server",
    },
    ...overrides,
  } as unknown as ApplicationReadinessStoppingDecision;
}

describe("approval readiness view", () => {
  it("shows the rubric score of the exact artifact and nothing of the report's text", () => {
    expect(approvalReadinessView(decision(), artifact, null)).toEqual({
      artifactId: "artifact-1",
      artifactVersion: 2,
      applicationReady: false,
      stopReason: "max-rounds",
      blockers: [
        { code: "unmet-rubric-threshold", dimension: "relevance", score: 0, threshold: 0.8 },
      ],
    });
    expect(approvalReadinessView(decision(), { ...artifact, version: 1 }, null)).toBeNull();
    expect(approvalReadinessView(null, artifact, null)).toBeNull();
  });

  it("marks a decision overridden only when the exact approved artifact records an override", () => {
    const approved = {
      ...artifact,
      checksum: "a".repeat(64),
      readinessOverride: {
        rationale: "must stay on the server",
        blockers: ["unmet-rubric-threshold" as const],
        createdAt: "2026-10-04T00:00:00.000Z",
      },
    };
    const { readinessOverride: _override, ...plain } = approved;
    const view = approvalReadinessView(decision(), artifact, approved);
    expect(view).toMatchObject({ applicationReady: false, overridden: true });
    expect(JSON.stringify(view)).not.toContain("on the server");
    for (const other of [{ ...approved, version: 1 }, plain]) {
      expect(approvalReadinessView(decision(), artifact, other)).not.toHaveProperty("overridden");
    }
    expect(
      approvalReadinessView(decision({ applicationReady: true, blockers: [] }), artifact, approved),
    ).not.toHaveProperty("overridden");
  });

  it("names a check the screens have words for, and leaves out one they do not", () => {
    const blockers = (checkCode: string) =>
      approvalReadinessView(
        decision({ blockers: [{ code: "deterministic-error", checkCode, requirementId: "r1" }] }),
        artifact,
        null,
      )?.blockers;
    expect(blockers("uncovered-requirement")).toEqual([
      { code: "deterministic-error", check: "uncovered-requirement" },
    ]);
    expect(blockers("future-check")).toEqual([{ code: "deterministic-error" }]);
  });
});
