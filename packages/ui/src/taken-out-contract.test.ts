import { describe, expect, it } from "vitest";
import {
  normalizeTakenOutResult,
  takenOutClaims,
  validateTakenOutInput,
} from "./taken-out-contract.js";

const finding = (round: number, code: string, message: string, extra: object = {}) => ({
  round,
  id: `f-${round}-${message}`,
  severity: "error",
  category: "evidence",
  code,
  message,
  decision: "pending",
  change: "new",
  ...extra,
});

const report = (rounds: number[], findings: object[]) => ({
  version: 1,
  rounds: rounds.map((number) => ({ number, state: "done", findings: 0, blocking: 0, gone: 0 })),
  findings,
});

describe("claims the simple path took out (#3620)", () => {
  it("lists unsupported claims an earlier round raised and the latest no longer does", () => {
    const claims = takenOutClaims(
      report(
        [1, 2],
        [
          finding(1, "unsupported-claim", "Led 40 engineers has no source", { claimId: "c1" }),
          finding(1, "unsupported-quantification", "30% growth has no source"),
          finding(1, "unsupported-claim", "Still here", { claimId: "c3" }),
          finding(1, "duplicate-content", "Repeated bullet"),
          finding(2, "unsupported-claim", "Still here", { claimId: "c3" }),
        ],
      ),
    );
    expect(claims).toEqual([
      { round: 1, message: "Led 40 engineers has no source" },
      { round: 1, message: "30% growth has no source" },
    ]);
  });

  it("counts a clean latest round, whose findings list is empty", () => {
    expect(takenOutClaims(report([1, 2], [finding(1, "unsupported-claim", "No source")]))).toEqual([
      { round: 1, message: "No source" },
    ]);
  });

  it("leaves out a claim the person kept", () => {
    expect(
      takenOutClaims(
        report([1, 2], [finding(1, "unsupported-claim", "Kept", { decision: "rejected" })]),
      ),
    ).toEqual([]);
  });

  it("reads nothing from a report it does not understand", () => {
    expect(takenOutClaims(null)).toEqual([]);
    expect(takenOutClaims({ rounds: [], findings: [] })).toEqual([]);
  });

  it("checks what crosses the bridge", () => {
    expect(validateTakenOutInput({ workspaceId: "owner", runId: "run-1" })).toEqual({
      workspaceId: "owner",
      runId: "run-1",
    });
    expect(validateTakenOutInput({ workspaceId: "owner", runId: "run-1", x: 1 })).toBeUndefined();
    expect(
      normalizeTakenOutResult({ runId: "run-1", claims: [{ round: 1, message: "No source" }] }),
    ).toEqual({ runId: "run-1", claims: [{ round: 1, message: "No source" }] });
    expect(normalizeTakenOutResult({ runId: "run-1", claims: [{ round: 1 }] })).toBeUndefined();
  });
});
