import { describe, expect, it } from "vitest";
import {
  applicationNameMaxLength,
  applicationStage,
  deriveApplicationStatus,
  normalizeApplicationName,
} from "./application.js";
import { type WorkflowState, workflowStates } from "./index.js";

describe("application name", () => {
  it("trims and accepts 1 to 120 characters", () => {
    expect(normalizeApplicationName("  Acme — Staff Engineer ")).toBe("Acme — Staff Engineer");
    expect(normalizeApplicationName("x".repeat(applicationNameMaxLength))).toHaveLength(120);
  });

  it("rejects blank and over-long names", () => {
    expect(() => normalizeApplicationName("   ")).toThrow(RangeError);
    expect(() => normalizeApplicationName("x".repeat(applicationNameMaxLength + 1))).toThrow(
      RangeError,
    );
  });
});

describe("deriveApplicationStatus", () => {
  it("maps every run state to a status", () => {
    const expected: Record<WorkflowState, string> = {
      collecting: "drafting",
      ingesting: "drafting",
      drafting: "drafting",
      reviewing: "in-review",
      revising: "in-review",
      "awaiting-approval": "in-review",
      paused: "in-review",
      stopped: "in-review",
      "budget-exhausted": "in-review",
      approved: "approved",
      exported: "exported",
    };
    for (const state of workflowStates) {
      expect(deriveApplicationStatus([{ state }], false), state).toBe(expected[state]);
    }
  });

  it("stays exported after a completed export unless its only run is back in progress", () => {
    for (const state of ["stopped", "budget-exhausted", "approved", "exported"]) {
      expect(deriveApplicationStatus([{ state }], true), state).toBe("exported");
    }
  });

  it("is collecting without runs", () => {
    expect(deriveApplicationStatus([], false)).toBe("collecting");
    expect(deriveApplicationStatus([], true)).toBe("exported");
  });

  it("is drafting while runs are only drafting", () => {
    expect(deriveApplicationStatus([{ state: "collecting" }, { state: "drafting" }], false)).toBe(
      "drafting",
    );
  });

  it("is in review once a run is past drafting", () => {
    for (const state of ["reviewing", "revising", "awaiting-approval", "paused", "stopped"]) {
      expect(deriveApplicationStatus([{ state }], false)).toBe("in-review");
    }
  });

  it("is approved once a run is approved, and exported once anything was exported", () => {
    expect(deriveApplicationStatus([{ state: "reviewing" }, { state: "approved" }], false)).toBe(
      "approved",
    );
    expect(deriveApplicationStatus([{ state: "approved" }], true)).toBe("exported");
    expect(deriveApplicationStatus([{ state: "exported" }], false)).toBe("exported");
  });
});

describe("a new review on an application that already has an outcome", () => {
  const exported = { state: "exported", startedAt: "2026-11-01T10:00:00.000Z" };
  const later = "2026-12-01T10:00:00.000Z";

  it("shows the new review while it is in progress", () => {
    for (const state of ["collecting", "ingesting", "drafting"]) {
      expect(deriveApplicationStatus([exported, { state, startedAt: later }], true), state).toBe(
        "drafting",
      );
    }
    for (const state of ["reviewing", "revising", "awaiting-approval", "paused"]) {
      expect(deriveApplicationStatus([exported, { state, startedAt: later }], true), state).toBe(
        "in-review",
      );
    }
  });

  it("returns to the earlier outcome when the new review ends without one", () => {
    for (const state of ["stopped", "budget-exhausted"]) {
      expect(deriveApplicationStatus([exported, { state, startedAt: later }], true), state).toBe(
        "exported",
      );
    }
    expect(
      deriveApplicationStatus(
        [
          { state: "approved", startedAt: exported.startedAt },
          { state: "stopped", startedAt: later },
        ],
        false,
      ),
    ).toBe("approved");
  });

  it("reads the newest run by its start time, whatever the order of the list", () => {
    expect(deriveApplicationStatus([{ state: "drafting", startedAt: later }, exported], true)).toBe(
      "drafting",
    );
    expect(
      deriveApplicationStatus(
        [exported, { state: "drafting", startedAt: "2026-10-01T10:00:00.000Z" }],
        true,
      ),
    ).toBe("exported");
  });
});

describe("application stage", () => {
  const base = { status: "in-review", runCount: 2, exportCount: 0, newestRunEnded: false } as const;

  it("names where an application stands for the candidate", () => {
    expect(applicationStage({ ...base, status: "collecting", runCount: 0 })).toBe("start-review");
    expect(applicationStage({ ...base, status: "drafting" })).toBe("drafting");
    expect(applicationStage(base)).toBe("reviewing");
    expect(applicationStage({ ...base, newestRunEnded: true })).toBe("review-ended");
    expect(applicationStage({ ...base, status: "approved", newestRunEnded: true })).toBe("export");
    expect(applicationStage({ ...base, status: "exported" })).toBe("done");
    expect(applicationStage({ ...base, status: "approved", exportCount: 1 })).toBe("done");
  });

  it("follows a new review on an application that was already downloaded", () => {
    expect(applicationStage({ ...base, status: "drafting", exportCount: 1 })).toBe("drafting");
    expect(applicationStage({ ...base, exportCount: 1 })).toBe("reviewing");
  });
});
