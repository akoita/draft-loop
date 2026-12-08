import { describe, expect, it } from "vitest";
import { createFixtureReviewState } from "./model.js";
import { initialFindingQueueState } from "./review.js";

describe("findings queue on the simple path (#3621)", () => {
  const findings = createFixtureReviewState().findings;

  it("opens on the blocking findings the person must settle", () => {
    expect(initialFindingQueueState(findings, true)).toEqual({
      filter: "blocking",
      expandedFindingId: "finding-unsupported-claim",
    });
  });

  it("opens on every finding that needs action under Show everything", () => {
    expect(initialFindingQueueState(findings, false).filter).toBe("needs-action");
  });

  it("opens on what needs action when nothing blocks", () => {
    const warningsOnly = findings.filter((finding) => finding.severity !== "error");
    expect(initialFindingQueueState(warningsOnly, true).filter).toBe("needs-action");
  });
});
