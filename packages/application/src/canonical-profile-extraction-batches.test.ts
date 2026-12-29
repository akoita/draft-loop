import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import { estimateCanonicalProfileExtractionBatches } from "./candidate-profile-derivation-estimate.js";
import { reconcileCanonicalCandidateProfileFacts } from "./candidate-profile-extraction.js";
import {
  extractCanonicalProfileBatches,
  planCanonicalProfileExtractionBatches,
} from "./canonical-profile-extraction-batches.js";
import { planCanonicalProfileExtractionCalls } from "./canonical-profile-extraction-plan.js";

const text = (id: string, length: number) =>
  `# ${id}\n${"Led a fictional platform team and shipped its release.\n".repeat(length)}`.slice(
    0,
    length,
  );
const source = (id: string, length: number, content = text(id, length)) => ({
  id,
  mediaType: "text/markdown",
  checksum: createHash("sha256").update(content).digest("hex"),
  text: content,
});
const reference = (id: string) => ({
  storeId: "store-1",
  knowledgeBaseId: "knowledge-1",
  sourceId: id,
  versionId: `${id}-v1`,
  kind: "candidate-provided" as const,
});
const ids = (batches: readonly (readonly { readonly id: string }[])[]) =>
  batches.flatMap((batch) => batch.map(({ id }) => id)).sort();

// One facts file of 338,000 characters among 15 others: 545,000 in all, too much for one operation.
const manyWithOneLarge = [
  source("facts", 338_000),
  ...Array.from({ length: 15 }, (_, index) => source(`file-${index + 10}`, 13_800)),
];

describe("canonical profile extraction batches", () => {
  it("keeps a set that fits one operation as it is", () => {
    const sources = [source("a", 200_000), source("b", 1_000)];
    expect(planCanonicalProfileExtractionBatches(sources)).toEqual([sources]);
    expect(planCanonicalProfileExtractionBatches([])).toEqual([]);
  });

  it("leaves no source out when a large file and many others need more than one operation", () => {
    const batches = planCanonicalProfileExtractionBatches(manyWithOneLarge);

    expect(batches).toHaveLength(2);
    expect(ids(batches)).toEqual(manyWithOneLarge.map(({ id }) => id).sort());
    expect(batches[0]?.map(({ id }) => id)).toContain("facts");
    expect(planCanonicalProfileExtractionCalls(batches[0] ?? [])?.length).toBeLessThanOrEqual(80);
  });

  it("reads copies of one file once, together", () => {
    const content = text("same", 300_000);
    const copies = ["x", "y", "z"].map((id) => source(id, 300_000, content));
    expect(planCanonicalProfileExtractionBatches(copies)).toEqual([copies]);

    const batches = planCanonicalProfileExtractionBatches([...copies, source("other", 300_000)]);
    expect(batches.map((batch) => batch.map(({ id }) => id))).toEqual([["x", "y", "z"], ["other"]]);
  });

  it("estimates every source it reads", () => {
    const pricing = { inputUsdPerMillionTokens: 1, outputUsdPerMillionTokens: 5 };
    const estimate = estimateCanonicalProfileExtractionBatches({
      batches: planCanonicalProfileExtractionBatches(manyWithOneLarge),
      reusedSourceCount: 0,
      budget: { pricing },
    });
    expect(estimate).toMatchObject({ extractedSourceCount: 16, extractedCharacters: 545_000 });
    expect(estimate.estimatedUsd?.low).toBeGreaterThan(2.3);
  });

  it("reports one progress over all operations and joins their facts", async () => {
    const batches = [["a"], ["b"]].map((batch) =>
      batch.map((id) => ({
        ...source(id, 60, "# Skills\n\nTypeScript\n"),
        reference: reference(id),
      })),
    );
    const onProgress = vi.fn();
    const results = await extractCanonicalProfileBatches(
      {
        extract: (request) => {
          request.onProgress?.({ completedCalls: 1, plannedCalls: 1 });
          return {
            schemaVersion: 1,
            facts: [
              {
                key: "skill",
                category: "skill",
                subjectKey: "typescript",
                field: "name",
                value: "TypeScript",
                evidence: [{ sourceId: request.sources[0]?.id, quote: "TypeScript" }],
              },
            ],
            issues: [],
          };
        },
      },
      batches,
      { operationId: "derive-1", allowProviderData: true, onProgress },
    );

    expect(onProgress.mock.calls.map(([progress]) => progress)).toEqual([
      { completedCalls: 1, plannedCalls: 2 },
      { completedCalls: 2, plannedCalls: 2 },
    ]);
    const joined = reconcileCanonicalCandidateProfileFacts({
      reusedFacts: [],
      carriedIssues: [],
      extracted: results,
    });
    // The same fact from two operations is one fact with both files behind it.
    expect(joined.facts).toHaveLength(1);
    expect(joined.facts[0]?.provenance.map(({ sourceId }) => sourceId)).toEqual(["a", "b"]);
  });
});
