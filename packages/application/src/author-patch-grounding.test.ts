import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import type { JsonObject, ModelResponse } from "@draft-loop/providers";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { buildAuthorArtifact } from "./author-output.js";
import { untouchedBlocksKept } from "./author-patch-grounding.js";
import { buildPatchedRevision } from "./author-targeted-revision.js";

const manifest = [{ id: "source", path: "/private/resume.md", checksum: "a".repeat(64) }];

function chunk(id: string, text: string, line: number): ScoredEvidenceChunk {
  return {
    id,
    workspaceId: "workspace",
    sourceId: "source",
    ordinal: line,
    lineStart: line,
    lineEnd: line,
    checksum: "b".repeat(64),
    text,
    rank: line,
  };
}

const migrationText = "Led the platform migration in 2021.";
const deployText = "Reduced deployment time by 40 percent.";
const educationText = "Education: MSc in Computer Science, University of Lyon, 2015.";
const evidence = [
  chunk("chunk-migration", migrationText, 1),
  chunk("chunk-deploy", deployText, 2),
  chunk("chunk-education", educationText, 3),
];

function block(type: "paragraph" | "bullet", text: string, chunkId: string): JsonObject {
  return { type, text, claims: [{ text, substantive: true, evidenceChunkIds: [chunkId] }] };
}

function draft(withEducation: boolean): DraftArtifact {
  return buildAuthorArtifact({
    proposal: {
      sections: [
        {
          title: "Experience",
          kind: "experience",
          blocks: [
            block("bullet", migrationText, "chunk-migration"),
            block("bullet", deployText, "chunk-deploy"),
          ],
        },
        ...(withEducation
          ? [
              {
                title: "Education",
                kind: "education",
                blocks: [block("bullet", educationText, "chunk-education")],
              },
            ]
          : []),
      ],
    },
    executionId: "execution-current",
    context: { language: "en", evidenceManifest: manifest },
    retrievedEvidence: evidence,
    createdAt: "2026-10-01T00:00:00.000Z",
  });
}

function context(requiredSections: string[]): ContextSnapshot {
  return {
    id: "context",
    language: "en",
    evidenceManifest: manifest,
    requirements: [],
    outputConstraints: { requiredSections },
  } as unknown as ContextSnapshot;
}

function response(edits: JsonObject[]): ModelResponse<JsonObject> {
  return { output: { edits } as unknown as JsonObject } as ModelResponse<JsonObject>;
}

const noEdit = { blockId: null, sectionId: null, afterBlockId: null, block: null, findingIds: [] };

function patch(base: DraftArtifact, required: string[], blockId: string, text: string) {
  return buildPatchedRevision(
    response([
      {
        ...noEdit,
        op: "replace",
        blockId,
        block: block("bullet", text, "chunk-deploy"),
      } as unknown as JsonObject,
    ]),
    {
      executionId: "execution-revision",
      context: context(required),
      currentArtifact: base,
      retrievedEvidence: evidence,
      acceptedFindingIds: undefined,
    },
  );
}

describe("patched revisions of a draft without a required section (#3948)", () => {
  it("keeps the patch when its base already lacked a section the app writes again", () => {
    const base = draft(false);
    const deploy = base.sections[0]?.blocks[1]?.id ?? "";

    const patched = patch(base, ["Education"], deploy, deployText);

    expect(patched.ok).toBe(true);
    expect(patched.ok && patched.omittedRequiredSections).toEqual(["Education"]);
  });

  it("refuses the patch when it empties a section its base held", () => {
    const base = draft(true);
    const education = base.sections[1]?.blocks[0]?.id ?? "";

    const patched = buildPatchedRevision(
      response([
        {
          ...noEdit,
          op: "replace",
          blockId: education,
          block: { type: "paragraph", text: "Education", claims: [] },
        } as unknown as JsonObject,
      ]),
      {
        executionId: "execution-revision",
        context: context(["Education"]),
        currentArtifact: base,
        retrievedEvidence: evidence,
        acceptedFindingIds: undefined,
      },
    );

    expect(patched).toEqual({ ok: false, reason: "invalid-artifact" });
  });

  it("refuses the patch when the missing section is one the app cannot write", () => {
    const base = draft(false);
    const deploy = base.sections[0]?.blocks[1]?.id ?? "";
    const project = "Projects: Built an open-source job scheduler in Rust, 2020.";

    const patched = buildPatchedRevision(
      response([
        {
          ...noEdit,
          op: "replace",
          blockId: deploy,
          block: block("bullet", deployText, "chunk-deploy"),
        } as unknown as JsonObject,
      ]),
      {
        executionId: "execution-revision",
        context: context(["Projects"]),
        currentArtifact: base,
        retrievedEvidence: [...evidence, chunk("chunk-project", project, 4)],
        acceptedFindingIds: undefined,
      },
    );

    expect(patched).toEqual({ ok: false, reason: "invalid-artifact" });
  });
});

describe("patched revisions with a line grounding shortens (#3948)", () => {
  const invented = "Reduced costs by 60 percent.";

  it("keeps the patch when the shortened line is one the patch wrote", () => {
    const base = draft(false);
    const deploy = base.sections[0]?.blocks[1]?.id ?? "";

    const patched = buildPatchedRevision(
      response([
        {
          ...noEdit,
          op: "replace",
          blockId: deploy,
          block: {
            type: "bullet",
            text: `${deployText} ${invented}`,
            claims: [deployText, invented].map((text) => ({
              text,
              substantive: true,
              evidenceChunkIds: ["chunk-deploy"],
            })),
          },
        } as unknown as JsonObject,
      ]),
      {
        executionId: "execution-revision",
        context: context([]),
        currentArtifact: base,
        retrievedEvidence: evidence,
        acceptedFindingIds: undefined,
      },
    );

    expect(patched.ok).toBe(true);
    expect(patched.ok && patched.shortenedBlocks).toBe(1);
    const texts = patched.ok ? patched.artifact.sections[0]?.blocks.map(({ text }) => text) : [];
    expect(texts).toEqual([migrationText, deployText]);
  });

  it("finds a changed line the patch did not name", () => {
    const base = draft(false);
    const [migration, deploy] = base.sections[0]?.blocks.map(({ id }) => id) ?? [];
    const changed: DraftArtifact = {
      ...base,
      sections: base.sections.map((section) => ({
        ...section,
        blocks: section.blocks.filter(({ id }) => id !== migration),
      })),
    };
    const edit = { ...noEdit, op: "replace" as const, blockId: deploy ?? "" };

    expect(untouchedBlocksKept(base, [edit] as never, base)).toBe(true);
    expect(untouchedBlocksKept(base, [edit] as never, changed)).toBe(false);
  });
});
