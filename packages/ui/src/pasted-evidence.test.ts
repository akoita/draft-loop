import { describe, expect, it } from "vitest";
import { pastedSourceTitle, pastedTextMaxLength, pastedTextProblem } from "./pasted-evidence.js";

const now = new Date(2026, 10, 7, 17, 5);

describe("pasted career evidence", () => {
  it("says why the text cannot be saved yet", () => {
    expect(pastedTextProblem("")).toBe("Paste or type some text first.");
    expect(pastedTextProblem("a".repeat(pastedTextMaxLength + 1))).toContain("too long");
    expect(pastedTextProblem("Some notes")).toBeUndefined();
  });

  it("makes the title safe for a file name, or names the paste by date and time", () => {
    expect(pastedSourceTitle("  Project: notes / 2023\n", now)).toBe("Project notes 2023");
    expect(pastedSourceTitle("x".repeat(300), now)).toHaveLength(120);
    expect(pastedSourceTitle(" ", now)).toBe("Pasted text 2026-11-07 17.05");
  });
});
