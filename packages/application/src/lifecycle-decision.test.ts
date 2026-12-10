import type { RunSnapshot } from "@draft-loop/orchestrator";
import { describe, expect, it } from "vitest";

import {
  lifecycleDecisionRecord,
  newestSavedRoundId,
  saveLifecycleDecision,
} from "./lifecycle-decision.js";

function snapshot(approvedArtifact: RunSnapshot["approvedArtifact"]): RunSnapshot {
  return { approvedArtifact } as RunSnapshot;
}

describe("lifecycle decision record", () => {
  it("records a final-check override with its blockers and reason", () => {
    const record = lifecycleDecisionRecord(
      "approve",
      snapshot({
        id: "artifact-1",
        version: 3,
        checksum: "a".repeat(64),
        readinessOverride: {
          rationale: "Checked coverage by hand.",
          blockers: ["unmet-rubric-threshold", "disputed-dimension"],
          createdAt: "2026-10-04T00:00:00.000Z",
        },
      }),
    );

    expect(record).toEqual({
      rationale:
        "Approved past failing final CV checks (unmet-rubric-threshold, disputed-dimension): Checked coverage by hand.",
      payload: { action: "approve", source: "cli", readinessOverride: true },
    });
  });

  it("keeps the plain approval and revision records unchanged", () => {
    const binding = { id: "artifact-1", version: 3, checksum: "a".repeat(64) };
    expect(lifecycleDecisionRecord("approve", snapshot(binding))).toEqual({
      rationale: "Approved through the explicit CLI approval command.",
      payload: { action: "approve", source: "cli" },
    });
    expect(lifecycleDecisionRecord("revision", snapshot(null)).rationale).toBe(
      "Revision requested through the explicit CLI command.",
    );
  });
});

describe("lifecycle decision round", () => {
  const saved = (ids: readonly string[]) => ({
    getRound: async (id: string) => (ids.includes(id) ? ({ id } as never) : undefined),
  });

  it("points at the newest saved round when the current one never started", async () => {
    expect(await newestSavedRoundId(saved(["run-1:round:1"]), "run-1", 2)).toBe("run-1:round:1");
    expect(await newestSavedRoundId(saved(["run-1:round:1", "run-1:round:2"]), "run-1", 2)).toBe(
      "run-1:round:2",
    );
    expect(await newestSavedRoundId(saved([]), "run-1", 1)).toBeNull();
  });

  it("saves a stop on a run whose asked-for round has no history yet", async () => {
    const decisions: { roundId: string | null }[] = [];
    await saveLifecycleDecision(
      {
        ...saved(["run-1:round:1"]),
        saveDecision: async (input) => {
          decisions.push(input);
          return { ...input, checksum: "a".repeat(64) };
        },
      },
      "workspace-1",
      "stop",
      { runId: "run-1", round: 2, artifact: null } as unknown as RunSnapshot,
    );
    expect(decisions.map(({ roundId }) => roundId)).toEqual(["run-1:round:1"]);
  });
});
