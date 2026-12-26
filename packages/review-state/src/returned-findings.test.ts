import { describe, expect, it } from "vitest";

import { returnedFindingIds } from "./returned-findings.js";

const evaluation = {
  blockingFindingRefs: [
    { identity: "unsupported|claim|experience#0/b1", findingId: "run-1:finding:v3:0:unsupported" },
    { identity: "omitted|evidence|ledger:a", findingId: "run-1:finding:v3:1:omitted" },
  ],
  persistingFindingIdentities: ["omitted|evidence|ledger:a"],
} as unknown as Parameters<typeof returnedFindingIds>[0];

describe("findings the last revision left unfixed", () => {
  it("names the review ids of the findings that persisted", () => {
    expect([...returnedFindingIds(evaluation)]).toEqual(["run-1:finding:v3:1:omitted"]);
  });

  it("names none on a first review or a run recorded before persistence was kept", () => {
    expect(returnedFindingIds(null).size).toBe(0);
    expect(
      returnedFindingIds({ ready: false } as unknown as Parameters<typeof returnedFindingIds>[0])
        .size,
    ).toBe(0);
  });
});
