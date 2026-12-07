import { describe, expect, it } from "vitest";
import { freeResumeKey } from "./simple-path-resume.js";

const base = {
  runId: "run-1",
  round: 2,
  executionStatus: "idle",
  retryReady: false,
  step: "critic",
};

describe("resuming a stopped run when it costs nothing (#3622)", () => {
  it("resumes an interrupted step", () => {
    expect(freeResumeKey({ ...base, executionStatus: "interrupted" })).toBe(
      "run-1:2:interrupted:critic",
    );
  });

  it("retries a failed step once its wait is over", () => {
    expect(freeResumeKey({ ...base, retryReady: true })).toBe("run-1:2:retry:critic");
  });

  it("leaves a running, paused or settled run alone", () => {
    expect(freeResumeKey(base)).toBeNull();
    expect(freeResumeKey({ ...base, executionStatus: "running" })).toBeNull();
    expect(freeResumeKey({ ...base, runId: "pending", executionStatus: "interrupted" })).toBeNull();
  });
});
