import { describe, expect, it } from "vitest";

import { approvalJustLanded, simplePathExportAction } from "./simple-path-export.js";

describe("download after approval on the simple path", () => {
  it("exports the Modern template as a PDF", () => {
    expect(simplePathExportAction).toEqual({ type: "export", format: "pdf" });
  });

  it("fires only for the run the person approved on this screen", () => {
    const approved = { runId: "run-2", state: "approved", approval: "approved" } as const;
    expect(approvalJustLanded(approved, "run-2")).toBe(true);
    // A run opened already approved was never seen pending here.
    expect(approvalJustLanded(approved, null)).toBe(false);
    expect(approvalJustLanded(approved, "run-1")).toBe(false);
  });

  it("does nothing once the CV is exported or while approval waits", () => {
    expect(
      approvalJustLanded({ runId: "run-2", state: "exported", approval: "approved" }, "run-2"),
    ).toBe(false);
    expect(
      approvalJustLanded(
        { runId: "run-2", state: "awaiting-approval", approval: "pending" },
        "run-2",
      ),
    ).toBe(false);
  });
});
