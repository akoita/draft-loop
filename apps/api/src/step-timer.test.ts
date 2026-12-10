import { describe, expect, it } from "vitest";

import { createStepTimer } from "./step-timer.js";

describe("createStepTimer", () => {
  it("adds each step's time under its name and keeps the total", async () => {
    let clock = 0;
    const timer = createStepTimer(() => clock);
    const result = await timer.step("status", async () => {
      clock += 40;
      return "done";
    });
    await timer.step("review", async () => {
      clock += 25;
    });
    await timer.step("review", () => {
      clock += 5;
    });
    expect(result).toBe("done");
    expect(timer.summary()).toEqual({ totalMs: 70, steps: { status: 40, review: 30 } });
  });

  it("times a step that fails and passes its error on", async () => {
    let clock = 0;
    const timer = createStepTimer(() => clock);
    await expect(
      timer.step("review", async () => {
        clock += 10;
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(timer.summary().steps).toEqual({ review: 10 });
  });
});
