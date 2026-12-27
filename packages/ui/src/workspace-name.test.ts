import { describe, expect, it } from "vitest";
import { maximumWorkspaceNameLength, normalizeWorkspaceDisplayName } from "./workspace-name.js";

describe("normalizeWorkspaceDisplayName", () => {
  it("trims and keeps spaces, accents and dashes", () => {
    expect(normalizeWorkspaceDisplayName("  Northwind — Staff Engineer  ")).toBe(
      "Northwind — Staff Engineer",
    );
    expect(normalizeWorkspaceDisplayName("Équipe Données (2026)")).toBe("Équipe Données (2026)");
  });

  it("enforces the 1 to 80 character bounds after trimming", () => {
    expect(normalizeWorkspaceDisplayName("   ")).toBeUndefined();
    expect(normalizeWorkspaceDisplayName("")).toBeUndefined();
    expect(normalizeWorkspaceDisplayName("a".repeat(maximumWorkspaceNameLength))).toBeDefined();
    expect(
      normalizeWorkspaceDisplayName("a".repeat(maximumWorkspaceNameLength + 1)),
    ).toBeUndefined();
  });

  it("rejects separators, control characters and non-strings", () => {
    for (const bad of ["a/b", "a\\b", "a\nb", "a\u0000b", "a\u007fb", ".", ".."]) {
      expect(normalizeWorkspaceDisplayName(bad)).toBeUndefined();
    }
    expect(normalizeWorkspaceDisplayName(42)).toBeUndefined();
    expect(normalizeWorkspaceDisplayName(undefined)).toBeUndefined();
  });
});
