import { describe, expect, it } from "vitest";

import { workflowStates } from "./index.js";
import {
  type RunEndingFacts,
  type RunEndingProviderAction,
  runEnding,
  runEndingHasWayOn,
} from "./run-ending.js";

const base: RunEndingFacts = {
  state: "awaiting-approval",
  running: false,
  interrupted: false,
  hasDraft: true,
  currentVersionChecked: true,
  providerFailure: null,
  roundsLeft: true,
  pointsToDecide: 0,
  finalCheckFails: false,
  setAside: false,
};

const facts = (overrides: Partial<RunEndingFacts>): RunEndingFacts => ({ ...base, ...overrides });

const summary = (input: RunEndingFacts) => {
  const value = runEnding(input);
  return {
    kind: value.kind,
    main: value.main === null ? null : `${value.main.action}:${value.main.cost}`,
    others: value.others.map((choice) => `${choice.action}:${choice.cost}`),
  };
};

describe("runEnding", () => {
  it.each([
    [
      "a running step",
      facts({ state: "revising", running: true }),
      { kind: "working", main: null, others: ["pause:free", "stop:free"] },
    ],
    [
      "an automatic retry",
      facts({
        state: "provider-error",
        providerFailure: { automaticRetry: true, actions: ["retry", "stop"] },
      }),
      { kind: "retrying", main: null, others: ["stop:free"] },
    ],
    [
      "a step cut off",
      facts({ state: "reviewing", interrupted: true }),
      { kind: "interrupted", main: "resume:run-budget", others: ["stop:free"] },
    ],
    [
      "a pause",
      facts({ state: "paused" }),
      { kind: "paused", main: "resume:run-budget", others: ["stop:free"] },
    ],
    [
      "a failed step with a retry",
      facts({
        state: "provider-error",
        providerFailure: { automaticRetry: false, actions: ["retry", "return-to-review", "stop"] },
      }),
      {
        kind: "provider-waiting",
        main: "retry:run-budget",
        others: ["return-to-checked:free", "stop:free"],
      },
    ],
    [
      "a failed step that can only return to review",
      facts({
        state: "provider-error",
        providerFailure: { automaticRetry: false, actions: ["return-to-review", "stop"] },
      }),
      { kind: "provider-waiting", main: "return-to-checked:free", others: ["stop:free"] },
    ],
    [
      "a failed step nothing resumes",
      facts({
        state: "provider-error",
        providerFailure: { automaticRetry: false, actions: ["stop"] },
      }),
      { kind: "provider-unrecoverable", main: "new-review:paid", others: ["leave:free"] },
    ],
    [
      "a checked draft ready",
      facts({}),
      {
        kind: "ready",
        main: "approve:free",
        others: ["request-revision:run-budget", "new-review:paid"],
      },
    ],
    [
      "points to decide",
      facts({ pointsToDecide: 2 }),
      {
        kind: "points",
        main: "decide-points:free",
        others: ["request-revision:run-budget", "new-review:paid"],
      },
    ],
    [
      "points on a run whose time or cost limit refuses a revision (#3699)",
      facts({ pointsToDecide: 2, revisionClosed: true }),
      { kind: "points", main: "decide-points:free", others: ["new-review:paid"] },
    ],
    [
      "a failing final check at the round limit",
      facts({ finalCheckFails: true, roundsLeft: false }),
      { kind: "checks", main: "approve-with-reason:free", others: ["new-review:paid"] },
    ],
    [
      "an unchecked newest version (#3678)",
      facts({ currentVersionChecked: false }),
      { kind: "unchecked", main: "new-review:paid", others: ["leave:free"] },
    ],
    [
      "a budget stop with a draft (#3639)",
      facts({ state: "budget-exhausted" }),
      {
        kind: "budget-stopped",
        main: "open-for-approval:free",
        others: ["new-review:paid", "leave:free"],
      },
    ],
    [
      "a budget stop without a draft",
      facts({ state: "budget-exhausted", hasDraft: false }),
      { kind: "budget-stopped", main: "new-review:paid", others: ["leave:free"] },
    ],
    [
      "a stop before any checked version",
      facts({ state: "stopped" }),
      { kind: "stopped", main: "new-review:paid", others: ["leave:free"] },
    ],
    [
      "a stop after a checked version (#3685)",
      facts({ state: "stopped", checkedVersionAvailable: true }),
      {
        kind: "stopped",
        main: "return-to-checked:free",
        others: ["new-review:paid", "leave:free"],
      },
    ],
    [
      "an unchecked newest version with a checked one before it",
      facts({ currentVersionChecked: false, checkedVersionAvailable: true }),
      {
        kind: "unchecked",
        main: "return-to-checked:free",
        others: ["new-review:paid", "leave:free"],
      },
    ],
    [
      "a failed step nothing resumes, after a checked version",
      facts({
        state: "provider-error",
        checkedVersionAvailable: true,
        providerFailure: { automaticRetry: false, actions: ["stop"] },
      }),
      {
        kind: "provider-unrecoverable",
        main: "return-to-checked:free",
        others: ["new-review:paid", "leave:free"],
      },
    ],
    [
      "a stop the person set aside",
      facts({ state: "stopped", setAside: true }),
      { kind: "stopped", main: "show-choices:free", others: ["new-review:paid"] },
    ],
    [
      "an approval",
      facts({ state: "approved" }),
      { kind: "approved", main: "download:free", others: ["new-review:paid"] },
    ],
    [
      "an export",
      facts({ state: "exported", setAside: true }),
      { kind: "exported", main: "download:free", others: ["new-review:paid"] },
    ],
  ])("offers the right choices for %s", (_name, input, expected) => {
    expect(summary(input)).toEqual(expected);
  });

  it("marks the round limit only while a run waits for approval", () => {
    expect(runEnding(facts({ roundsLeft: false })).roundLimit).toBe(true);
    expect(runEnding(facts({ state: "stopped", roundsLeft: false })).roundLimit).toBe(false);
  });

  it("never leaves a run without a way on, whatever its state and facts", () => {
    const states = [...workflowStates, "provider-error", "unknown-state"];
    const failures: (RunEndingFacts["providerFailure"] | null)[] = [
      null,
      { automaticRetry: true, actions: ["retry", "stop"] },
      ...(
        [
          [],
          ["stop"],
          ["retry"],
          ["return-to-review"],
          ["retry", "return-to-review", "stop"],
        ] as RunEndingProviderAction[][]
      ).map((actions) => ({ automaticRetry: false, actions })),
    ];
    const flags = [false, true];
    let checked = 0;
    for (const state of states)
      for (const providerFailure of failures)
        for (const running of flags)
          for (const interrupted of flags)
            for (const hasDraft of flags)
              for (const currentVersionChecked of flags)
                for (const checkedVersionAvailable of flags)
                  for (const roundsLeft of flags)
                    for (const revisionClosed of flags)
                      for (const pointsToDecide of [0, 3])
                        for (const finalCheckFails of flags)
                          for (const setAside of flags) {
                            const input: RunEndingFacts = {
                              state,
                              running,
                              interrupted,
                              hasDraft,
                              currentVersionChecked,
                              checkedVersionAvailable,
                              providerFailure,
                              roundsLeft,
                              revisionClosed,
                              pointsToDecide,
                              finalCheckFails,
                              setAside,
                            };
                            const value = runEnding(input);
                            if (!runEndingHasWayOn(value)) {
                              throw new Error(`Dead end: ${JSON.stringify(input)}`);
                            }
                            expect(value.others.length).toBeLessThanOrEqual(3);
                            checked += 1;
                          }
    expect(checked).toBeGreaterThan(10_000);
  });
});
