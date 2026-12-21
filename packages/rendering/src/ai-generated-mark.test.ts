import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { aiGeneratedKeyword, aiGeneratedStatement } from "./ai-generated-mark.js";
import { renderArtifact } from "./index.js";

const artifact: DraftArtifact = {
  schemaVersion: 1,
  id: "artifact-ai-mark",
  version: 1,
  parentVersionId: null,
  createdAt: "2026-12-21T10:00:00.000Z",
  language: "en",
  sections: [
    {
      id: "sec-summary",
      title: "Summary",
      kind: "summary",
      order: 0,
      blocks: [{ id: "blk-1", type: "paragraph", text: "Backend engineer.", claimIds: [] }],
    },
  ],
  claims: [],
  decisions: [],
};

const generatedAt = "2026-12-21T12:00:00.000Z";

function text(content: string | Uint8Array): string {
  return typeof content === "string" ? content : new TextDecoder("latin1").decode(content);
}

describe("AI-generated mark in exported documents", () => {
  it("marks a DOCX in its core properties", () => {
    const docx = text(renderArtifact(artifact, "docx", { generatedAt }).content);
    const core = docx.slice(
      docx.indexOf("<cp:coreProperties"),
      docx.indexOf("</cp:coreProperties>"),
    );

    expect(core).toContain(`<cp:keywords>${aiGeneratedKeyword}</cp:keywords>`);
    expect(core).toContain(`<dc:description>${aiGeneratedStatement}</dc:description>`);
  });

  it("marks a PDF in its information dictionary", () => {
    const pdf = text(renderArtifact(artifact, "pdf", { generatedAt }).content);

    expect(pdf).toContain(`/Keywords (${aiGeneratedKeyword})`);
    expect(pdf).toContain(`/Subject (${aiGeneratedStatement})`);
  });
});
