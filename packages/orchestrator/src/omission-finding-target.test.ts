import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { findingIdentity, targetOf } from "./finding-attribution.js";
import { omissionEvidenceId } from "./omission-finding-target.js";

const code = "coverage-omitted-accomplishment";
const message = (chunkId: string) =>
  `The CV left out "Cut fictional costs (by 20%)" (${chunkId}, Engineer at Northwind; serves theme-1 Delivery). Move: add it to Experience.`;
const artifact = { id: "artifact-1", sections: [], claims: [] } as unknown as DraftArtifact;

describe("omission findings target their evidence (#3471)", () => {
  it("reads the chunk id the omission check names", () => {
    expect(omissionEvidenceId({ code, message: message("chunk-7") })).toBe("chunk-7");
    expect(
      omissionEvidenceId({
        code,
        message: message("chunk-7").replace("left out", "mentioned only"),
      }),
    ).toBe("chunk-7");
  });

  it("ignores other codes and free-form omission messages", () => {
    expect(omissionEvidenceId({ code: "weak-verb", message: message("chunk-7") })).toBeUndefined();
    expect(
      omissionEvidenceId({ code, message: "The CV omits the migration from chunk-7." }),
    ).toBeUndefined();
  });

  it("keeps distinct omissions distinct and matches one omission across rounds", () => {
    const identity = (chunkId: string, text = message(chunkId)) =>
      findingIdentity({ code, target: targetOf(artifact, { code, message: text }) }, artifact);
    expect(identity("chunk-7")).not.toBe(identity("chunk-9"));
    expect(identity("chunk-7")).toBe(
      identity("chunk-7", message("chunk-7").replace("Cut fictional costs", "Reduced costs")),
    );
    expect(targetOf(artifact, { code, message: "free form" })).toEqual({
      kind: "artifact",
      id: "artifact-1",
    });
  });

  it("targets the ledger entry when the reference names one, so one chunk's omissions stay apart (#3581)", () => {
    const identity = (reference: string) =>
      findingIdentity(
        { code, target: targetOf(artifact, { code, message: message(reference) }) },
        artifact,
      );
    expect(omissionEvidenceId({ code, message: message("ledger:e1 chunk-7") })).toBe("ledger:e1");
    expect(identity("ledger:e1 chunk-7")).not.toBe(identity("ledger:e2 chunk-7"));
    expect(identity("ledger:e1 chunk-7")).toBe(identity("ledger:e1 chunk-9"));
  });
});
