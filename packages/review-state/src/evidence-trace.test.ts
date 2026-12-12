import { describe, expect, it } from "vitest";

import { type EvidenceTraceRecords, evidenceTrace } from "./evidence-trace.js";

// A synthetic run: fictional requirement and evidence ids only (#3793).
const records: EvidenceTraceRecords = {
  workspaceId: "ws-1",
  runId: "run-1",
  map: {
    gradingStatus: "graded",
    entries: [
      {
        requirementId: "r-reliability",
        candidates: [
          { id: "e-ungraded" },
          { id: "e-unsupported", grade: "does-not-support" },
          { id: "e-selected", grade: "supports" },
          { id: "e-replaced", grade: "partly-supports" },
          { id: "e-lost", grade: "supports" },
          { id: "e-kept", grade: "supports" },
        ],
      },
    ],
  },
  selection: {
    ledger: { id: "ledger-1", version: 2 },
    items: [
      { entryId: "e-selected", tier: "should-include", supports: ["r-reliability"] },
      { entryId: "e-replaced", tier: "cut", supports: ["r-reliability"] },
      { entryId: "e-lost", tier: "must-include", supports: ["r-reliability"] },
      { entryId: "e-kept", tier: "must-include", supports: ["r-reliability"] },
      { entryId: "e-other", tier: "must-include", supports: ["r-teamwork"] },
    ],
  },
  drafts: [
    {
      version: 1,
      blocks: [
        { blockId: "b1", citedIds: ["e-lost"] },
        { blockId: "b2", citedIds: ["e-kept"] },
      ],
    },
    { version: 2, blocks: [{ blockId: "b7", citedIds: ["e-kept"] }] },
  ],
  findings: [
    { id: "f-2", code: "omitted-accomplishment", requirementId: "r-reliability", blocking: true },
    { id: "f-1", code: "uncovered-requirement", requirementId: "r-teamwork", blocking: false },
  ],
};
const request = { workspaceId: "ws-1", runId: "run-1", requirementId: "r-reliability" };

describe("a requirement's evidence trace (#3793)", () => {
  it("tells every evidence path apart", () => {
    const trace = evidenceTrace(records, request);
    if (trace.status !== "traced") throw new Error("The trace was refused.");
    expect(Object.fromEntries(trace.items.map(({ id, disposition }) => [id, disposition]))).toEqual(
      {
        "e-kept": "retained",
        "e-lost": "lost-in-revision",
        "e-replaced": "intentionally-replaced",
        "e-selected": "selected-uncited",
        "e-ungraded": "ungraded",
        "e-unsupported": "unsupported",
      },
    );
    expect(trace.items.find(({ id }) => id === "e-kept")?.blockIds).toEqual(["b7"]);
    expect(trace.grading).toBe("partial");
    expect(trace.findingIds).toEqual(["f-2"]);
    expect(trace.actions).toEqual(["decide-finding", "request-revision"]);
  });

  it("says never retrieved for an id the map does not hold, and unknown without history", () => {
    const asked = evidenceTrace(records, { ...request, evidenceIds: ["e-pinned"] });
    if (asked.status !== "traced") throw new Error("The trace was refused.");
    expect(asked.items.find(({ id }) => id === "e-pinned")?.disposition).toBe("never-retrieved");
    const without = evidenceTrace({ workspaceId: "ws-1", runId: "run-1" }, request);
    expect(without).toMatchObject({ status: "traced", grading: "unknown", items: [] });
    const other = evidenceTrace(records, { ...request, requirementId: "r-teamwork" });
    if (other.status !== "traced") throw new Error("The trace was refused.");
    expect(other.items).toEqual([
      {
        id: "e-other",
        disposition: "selected-uncited",
        grade: null,
        tier: "must-include",
        blockIds: [],
      },
    ]);
  });

  it("covers a run without a selection", () => {
    const { selection: _selection, ...unselected } = records;
    const trace = evidenceTrace(unselected, request);
    if (trace.status !== "traced") throw new Error("The trace was refused.");
    expect(trace.items.find(({ id }) => id === "e-selected")?.disposition).toBe("unknown");
    expect(trace.items.find(({ id }) => id === "e-kept")?.disposition).toBe("retained");
  });

  it("refuses another workspace, another run and a mismatched ledger version", () => {
    expect(evidenceTrace(records, { ...request, workspaceId: "ws-2" })).toEqual({
      status: "refused",
      reason: "other-workspace",
    });
    expect(evidenceTrace(records, { ...request, runId: "run-2" })).toMatchObject({
      status: "refused",
    });
    expect(evidenceTrace(records, { ...request, ledger: { id: "ledger-1", version: 3 } })).toEqual({
      status: "refused",
      reason: "version-mismatch",
    });
    expect(
      evidenceTrace(records, { ...request, ledger: { id: "ledger-1", version: 2 } }).status,
    ).toBe("traced");
  });

  it("returns ids, codes and counts only", () => {
    const text = JSON.stringify(evidenceTrace(records, request));
    expect(text).not.toMatch(/reason|excerpt|message|text/u);
  });
});
