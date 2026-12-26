import type { RunSnapshot } from "@draft-loop/orchestrator";
import { describe, expect, it } from "vitest";

import { serviceAccountFailure, serviceCreditOutcome } from "./service-provider-account.js";

const run = (parts: object) =>
  ({ artifact: null, executionHistory: [], ...parts }) as unknown as RunSnapshot;
const extraRounds = [{ round: 3 }];
const criticRound = (round: number) => [{ step: "critic", status: "completed", round }];

describe("a failure of the service's own provider account", () => {
  it.each([
    ["no draft", run({}), "returned"],
    ["a draft", run({ artifact: {} }), "used"],
    [
      "an extra round without a checked version",
      run({ artifact: {}, extraRounds, executionHistory: criticRound(2) }),
      "extra-round-returned",
    ],
    [
      "an extra round whose version was checked",
      run({ artifact: {}, extraRounds, executionHistory: criticRound(3) }),
      "used",
    ],
  ])("names the credits the worker settles for %s", (_label, snapshot, outcome) => {
    expect(serviceCreditOutcome(snapshot)).toBe(outcome);
  });

  it("changes only the failure of a spent account", () => {
    expect(serviceAccountFailure("quota-exhausted", run({}))).toMatchObject({
      serviceCredit: "returned",
      explanation: expect.stringContaining("nothing for you to fix"),
    });
    expect(serviceAccountFailure("invalid-response", run({}))).toEqual({});
  });
});
