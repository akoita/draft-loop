import type { ContextSnapshot } from "@draft-loop/domain";
import { type DraftArtifact, draftArtifactSchema } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import {
  compactEvidenceReferenceTableInstructions,
  evidenceReferenceTableInstructions,
  minimumCompactedExcerptCharacters,
  modelFacingArtifactWithCompactEvidenceTable,
  modelFacingArtifactWithEvidenceTable,
} from "./provider-artifact-input.js";
import { modelFacingArtifact } from "./provider-context.js";

type EvidenceReference = DraftArtifact["claims"][number]["evidence"][number];

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Expected a fixture value.");
  return value;
}

function contextWithManifest(
  entries: readonly { readonly path: string; readonly checksum: string }[],
): ContextSnapshot {
  return {
    id: "context-fictional",
    evidenceManifest: entries.map(({ path, checksum }, index) => ({
      id: `source-${index + 1}`,
      path,
      checksum,
    })),
  } as unknown as ContextSnapshot;
}

function fixtureArtifact(
  evidenceByClaim: readonly (readonly EvidenceReference[])[],
): DraftArtifact {
  const claimIds = evidenceByClaim.map((_, index) => `claim-${index + 1}`);
  return draftArtifactSchema.parse({
    schemaVersion: 1,
    id: "artifact-fictional",
    version: 1,
    parentVersionId: null,
    createdAt: "2026-09-27T00:00:00.000Z",
    language: "en",
    sections: [
      {
        id: "section-1",
        title: "Experience",
        kind: "experience",
        order: 0,
        blocks: [
          {
            id: "block-1",
            type: "bullet",
            text: "A fictional, source-supported accomplishment.",
            claimIds,
          },
        ],
      },
    ],
    claims: evidenceByClaim.map((evidence, index) => ({
      id: claimIds[index],
      text: "A fictional, source-supported accomplishment.",
      sectionId: "section-1",
      blockId: "block-1",
      substantive: true,
      status: "unverified",
      evidence,
    })),
    decisions: [],
  });
}

function largeReferences(): EvidenceReference[] {
  return Array.from({ length: 19 }, (_, index) => ({
    sourcePath: `/fictional/local/source-${index + 1}.md`,
    sourceChecksum: `${(index + 1).toString(16).repeat(64)}`,
    locator: `line:${index + 1}`,
    excerpt: `${String.fromCharCode(65 + index)}${"x".repeat(3_999)}`,
  }));
}

describe("provider artifact evidence reference table", () => {
  it("keeps a large complete request under the transport cap and resolves every claim link", () => {
    const references = largeReferences();
    const artifact = fixtureArtifact(
      Array.from({ length: 373 }, (_, index) => [required(references[index % references.length])]),
    );
    const context = contextWithManifest(
      references.map(({ sourcePath, sourceChecksum }) => ({
        path: sourcePath,
        checksum: sourceChecksum ?? "",
      })),
    );
    const promptContext = {
      evidenceManifest: context.evidenceManifest.map((source, index) => ({
        ...source,
        path: `evidence-source-${index + 1}`,
      })),
    };
    const originalJson = JSON.stringify(artifact);
    const pathProjected = modelFacingArtifact(artifact, context);
    const projected = modelFacingArtifactWithEvidenceTable(artifact, context);
    const wholeRequest = JSON.stringify({
      systemPrompt: evidenceReferenceTableInstructions,
      input: {
        executionId: "execution-fictional",
        runId: "run-fictional",
        round: 1,
        context: promptContext,
        retrievedEvidence: [],
        achievementPlan: { status: "ready", items: [] },
        currentArtifact: projected,
        findings: [],
      },
    });
    const expandedRequest = JSON.stringify({
      input: { currentArtifact: pathProjected },
    });

    expect(expandedRequest.length).toBeGreaterThan(1_048_576);
    expect(wholeRequest.length).toBeLessThan(1_048_576);
    expect(wholeRequest.length).toBeLessThan(250_000);
    expect(projected.evidenceEncoding).toBe("reference-table-v1");
    expect(Object.keys(projected.evidenceReferences)).toHaveLength(19);
    expect(projected.claims).toHaveLength(373);

    const reconstructedClaims = projected.claims.map(({ evidenceReferenceIds, ...claim }) => ({
      ...claim,
      evidence: evidenceReferenceIds.map((id) => required(projected.evidenceReferences[id])),
    }));
    expect(reconstructedClaims).toEqual(pathProjected.claims);
    const { claims: _projectedClaims, ...projectedFields } = projected;
    const { claims: _pathProjectedClaims, ...pathProjectedFields } = pathProjected;
    expect(projectedFields).toMatchObject({
      ...pathProjectedFields,
      evidenceEncoding: "reference-table-v1",
    });
    expect(projected.sections).toEqual(artifact.sections);
    expect(projected.decisions).toEqual(artifact.decisions);
    expect(projected.claims[0]).not.toHaveProperty("evidence");
    expect(JSON.stringify(projected)).not.toContain("/fictional/local/");
    expect(wholeRequest).not.toContain("/fictional/local/");
    expect(JSON.stringify(artifact)).toBe(originalJson);
  });

  it("deduplicates only complete identical references and preserves repeated link order", () => {
    const base: EvidenceReference = {
      sourcePath: "/fictional/local/source.md",
      sourceChecksum: "a".repeat(64),
      locator: "line:1",
      excerpt: "A fictional excerpt.",
    };
    const variants: EvidenceReference[] = [
      base,
      base,
      { ...base, locator: "line:2" },
      { ...base, sourceChecksum: "b".repeat(64) },
      { ...base, excerpt: "A different fictional excerpt." },
      { ...base, sourcePath: "/fictional/local/other.md" },
    ];
    const artifact = fixtureArtifact([variants]);
    const context = contextWithManifest([
      { path: base.sourcePath, checksum: required(base.sourceChecksum) },
    ]);
    const projected = modelFacingArtifactWithEvidenceTable(artifact, context);
    const ids = projected.claims[0]?.evidenceReferenceIds;

    expect(ids).toHaveLength(6);
    expect(ids?.[0]).toBe(ids?.[1]);
    expect(new Set(ids).size).toBe(5);
    expect(ids?.slice(2).every((id) => id !== ids[0])).toBe(true);
    expect(ids?.map((id) => required(projected.evidenceReferences[id]))).toEqual(
      modelFacingArtifact(artifact, context).claims[0]?.evidence,
    );
    expect(Object.keys(projected.evidenceReferences)).toEqual(
      Array.from({ length: 5 }, (_, index) => `ref-${index + 1}`),
    );
    expect(JSON.stringify(projected)).not.toContain("/fictional/local/");
  });
});

describe("compact evidence reference table (#1986)", () => {
  it("cites a retrieved chunk by id instead of repeating its text, and keeps other excerpts", () => {
    const references = largeReferences().slice(0, 3);
    const artifact = fixtureArtifact(references.map((reference) => [reference]));
    const context = contextWithManifest(
      references.map(({ sourcePath, sourceChecksum }) => ({
        path: sourcePath,
        checksum: sourceChecksum ?? "",
      })),
    );
    // The first two excerpts are whole retrieved chunks; the third is not retrieved.
    const retrievedEvidence = references
      .slice(0, 2)
      .map(({ excerpt }, index) => ({ id: `chunk-${index + 1}`, text: excerpt }));

    const full = modelFacingArtifactWithEvidenceTable(artifact, context);
    const compact = modelFacingArtifactWithCompactEvidenceTable(
      artifact,
      context,
      retrievedEvidence,
    );

    expect(compact.evidenceEncoding).toBe("reference-table-v2");
    expect(compact.claims).toEqual(full.claims);
    const entries = Object.values(compact.evidenceReferences);
    expect(
      entries.map((entry) => ("excerpt" in entry ? "excerpt" : entry.retrievedEvidenceChunkId)),
    ).toEqual(["chunk-1", "chunk-2", "excerpt"]);
    // A pointer entry names only the chunk and the locator: the chunk carries the source.
    expect(entries[0]).toEqual({
      locator: references[0]?.locator,
      retrievedEvidenceChunkId: "chunk-1",
    });
    expect(JSON.stringify(compact).length).toBeLessThan(JSON.stringify(full).length / 2);
  });

  it("cites the chunk an excerpt with a locator is found in, and keeps the locator", () => {
    const chunk = { id: "chunk-1", text: `Lead.\n${"m".repeat(200)}\n${"n".repeat(200)}\nTail.` };
    const inside = { ...required(largeReferences()[0]), excerpt: "m".repeat(200) };
    const references: EvidenceReference[] = [
      { ...inside, locator: "line:2" },
      { ...inside, locator: undefined } as unknown as EvidenceReference,
      { ...inside, locator: "line:3", excerpt: "n".repeat(39) },
      { ...inside, locator: "line:4", excerpt: "Not in any retrieved chunk, so it stays." },
    ];
    const artifact = fixtureArtifact(references.map((reference) => [reference]));
    const context = contextWithManifest([
      { path: inside.sourcePath, checksum: inside.sourceChecksum ?? "" },
    ]);

    const compact = modelFacingArtifactWithCompactEvidenceTable(artifact, context, [chunk]);

    const entries = Object.values(compact.evidenceReferences);
    expect(entries).toHaveLength(4);
    expect(entries[0]).toEqual({ locator: "line:2", retrievedEvidenceChunkId: "chunk-1" });
    // Without a locator the critic could not tell which lines were cited; a short excerpt is
    // cheaper than the lookup; an excerpt no chunk holds has nowhere to point.
    expect(entries.slice(1).every((entry) => "excerpt" in entry)).toBe(true);
    expect(compactEvidenceReferenceTableInstructions).toContain(
      "the chunk's text at the entry's locator",
    );
    expect(minimumCompactedExcerptCharacters).toBe(40);
  });

  it("keeps the excerpt of a line the app wrote from the career profile (#3949)", () => {
    const chunk = { id: "chunk-1", text: `Other project.\n${"m".repeat(200)}\nTail.` };
    const profileLine = {
      ...required(largeReferences()[0]),
      excerpt: "m".repeat(200),
      locator: "version:3",
    };
    const artifact = fixtureArtifact([[profileLine]]);
    const context = contextWithManifest([
      { path: profileLine.sourcePath, checksum: profileLine.sourceChecksum ?? "" },
    ]);

    const compact = modelFacingArtifactWithCompactEvidenceTable(artifact, context, [chunk]);

    // A version names no lines, so a pointer would show the critic the chunk's whole text.
    expect(Object.values(compact.evidenceReferences)).toEqual([
      expect.objectContaining({ excerpt: "m".repeat(200), locator: "version:3" }),
    ]);
  });
});
