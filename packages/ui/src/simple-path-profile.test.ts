import { describe, expect, it } from "vitest";
import { autoRebuildKey } from "./simple-path-profile.js";
import {
  normalizeTransmissionGrantResult,
  validateTransmissionGrantInput,
} from "./transmission-grant-contract.js";

const base = {
  enabled: true,
  primaryAction: "update",
  outcomeKind: "reviewed",
  sourceCount: 3,
  provider: "anthropic",
  versionKey: "career@2",
};

describe("rebuilding the profile on the simple path (#3599)", () => {
  it("rebuilds a reviewed profile out of date with the documents", () => {
    expect(autoRebuildKey(base)).toBe("update:career@2");
  });

  it("builds a first profile once the page found none", () => {
    expect(
      autoRebuildKey({
        ...base,
        primaryAction: "generate",
        outcomeKind: "no-version",
        versionKey: "",
      }),
    ).toBe("generate:");
  });

  it("waits while the page loads, after a failed build, and without documents", () => {
    expect(
      autoRebuildKey({ ...base, primaryAction: "generate", outcomeKind: "unloaded" }),
    ).toBeNull();
    expect(
      autoRebuildKey({ ...base, primaryAction: "generate", outcomeKind: "extraction-failure" }),
    ).toBeNull();
    expect(autoRebuildKey({ ...base, sourceCount: 0 })).toBeNull();
    expect(autoRebuildKey({ ...base, sourceCount: undefined })).toBeNull();
  });

  it("leaves a profile under review, Show everything and an unknown company alone", () => {
    expect(autoRebuildKey({ ...base, primaryAction: "review" })).toBeNull();
    expect(autoRebuildKey({ ...base, enabled: false })).toBeNull();
    expect(autoRebuildKey({ ...base, provider: undefined })).toBeNull();
  });

  it("checks the grant that crosses the bridge", () => {
    expect(validateTransmissionGrantInput({ workspaceId: "owner" })).toEqual({
      workspaceId: "owner",
    });
    expect(validateTransmissionGrantInput({ workspaceId: "owner", extra: 1 })).toBeUndefined();
    expect(normalizeTransmissionGrantResult({ providers: ["anthropic", "openai"] })).toEqual({
      providers: ["anthropic", "openai"],
    });
    expect(normalizeTransmissionGrantResult({ providers: ["Anthropic Inc"] })).toBeUndefined();
  });
});
