import { describe, expect, it } from "vitest";

import {
  approvalReadinessNextStep,
  decidedBlockingFindings,
} from "./approval-readiness-next-step.js";

describe("approval readiness next step", () => {
  it("counts rejected and overridden blocking findings only", () => {
    expect(
      decidedBlockingFindings([
        { severity: "error", decision: "rejected" },
        { severity: "error", decision: "overridden" },
        { severity: "error", decision: "accepted" },
        { severity: "error", decision: "pending" },
        { severity: "warning", decision: "rejected" },
      ]),
    ).toBe(2);
  });

  it("says decisions do not change the draft and offers a revision while rounds remain", () => {
    const line = approvalReadinessNextStep({ decidedBlocking: 2, revisionAvailable: true });
    expect(line).toContain("Your decisions on 2 blocking findings are recorded");
    expect(line).toContain("Request a revision");
  });

  it("offers a new review at the round limit", () => {
    const line = approvalReadinessNextStep({ decidedBlocking: 1, revisionAvailable: false });
    expect(line).toContain("Your decision on 1 blocking finding is recorded");
    expect(line).toContain("start a new review");
    expect(line).not.toContain("Request a revision");
  });

  it("gives only the remedy when nothing was decided", () => {
    expect(approvalReadinessNextStep({ decidedBlocking: 0, revisionAvailable: true })).toBe(
      "Request a revision to change the draft, or use Approve with override and give your reason.",
    );
  });
});
