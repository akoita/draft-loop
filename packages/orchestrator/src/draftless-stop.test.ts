import { describe, expect, it } from "vitest";

import { type RunSnapshot, shownRunState, stoppedWithoutDraft } from "./index.js";

const run = (state: RunSnapshot["state"], draft: boolean) =>
  ({ state, artifact: draft ? {} : null }) as Pick<RunSnapshot, "state" | "artifact">;

describe("a run stopped before its first draft (#4121)", () => {
  it("reads as a budget stop, also when an earlier engine sent it to approval", () => {
    for (const state of ["awaiting-approval", "budget-exhausted"] as const) {
      expect(stoppedWithoutDraft(run(state, false))).toBe(true);
      expect(shownRunState(run(state, false))).toBe("budget-exhausted");
    }
  });

  it("keeps the state of a run with a draft or still writing one", () => {
    expect(shownRunState(run("awaiting-approval", true))).toBe("awaiting-approval");
    expect(stoppedWithoutDraft(run("budget-exhausted", true))).toBe(false);
    expect(shownRunState(run("drafting", false))).toBe("drafting");
  });
});
