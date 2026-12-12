import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import type { JsonObject, ModelResponse } from "@draft-loop/providers";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { createAuthorAdjudicationPrompt } from "./author-adjudication.js";
import { buildAuthorArtifact } from "./author-output.js";
import {
  type AuthorPageFit,
  authorPageFit,
  fitRevisionToPageTarget,
  maximumPageFitRequests,
  measurePageFit,
  pageFitMarginLines,
  pageTargetFindings,
  usablePageFitEdits,
} from "./author-page-fit.js";
import { pageFitInstructions } from "./author-page-fit-prompts.js";

const manifest = [{ id: "source", path: "/private/resume.md", checksum: "a".repeat(64) }];

const roleText = "Platform engineer | Northwind | 2019 to 2024";

/** A bullet long enough to wrap onto a second line, so it is never gathered into a compact list. */
function bulletText(index: number): string {
  return `Delivered platform capability number ${index} for the payments group, covering design, rollout, monitoring and the handover to the operations team in 2021.`;
}

function evidenceFor(bullets: number): ScoredEvidenceChunk[] {
  return [roleText, ...Array.from({ length: bullets }, (_, index) => bulletText(index))].map(
    (text, line) => ({
      id: `chunk-${line}`,
      workspaceId: "workspace",
      sourceId: "source",
      ordinal: line,
      lineStart: line,
      lineEnd: line,
      checksum: "b".repeat(64),
      text,
      rank: line,
    }),
  );
}

function proposalBlock(type: "paragraph" | "bullet", text: string, chunkId: string) {
  return { type, text, claims: [{ text, substantive: true, evidenceChunkIds: [chunkId] }] };
}

/** A CV of one role with this many two-line bullets. */
function draft(bullets: number, evidence = evidenceFor(bullets)): DraftArtifact {
  return buildAuthorArtifact({
    proposal: {
      sections: [
        {
          title: "Experience",
          kind: "experience",
          blocks: [
            proposalBlock("paragraph", roleText, "chunk-0"),
            ...Array.from({ length: bullets }, (_, index) =>
              proposalBlock("bullet", bulletText(index), `chunk-${index + 1}`),
            ),
          ],
        },
      ],
    },
    executionId: "execution-current",
    context: { language: "en", evidenceManifest: manifest },
    retrievedEvidence: evidence,
    createdAt: "2026-10-01T00:00:00.000Z",
  });
}

const context = {
  id: "context",
  language: "en",
  evidenceManifest: manifest,
  requirements: [],
  outputConstraints: { requiredSections: [] },
} as unknown as ContextSnapshot;

function blocksOf(artifact: DraftArtifact) {
  return artifact.sections.flatMap(({ blocks }) => blocks);
}

const noEdit = { blockId: null, sectionId: null, afterBlockId: null, block: null, findingIds: [] };

function deletes(artifact: DraftArtifact, from: number, count: number): JsonObject {
  return {
    edits: blocksOf(artifact)
      .slice(from, from + count)
      .map(({ id }) => ({ ...noEdit, op: "delete", blockId: id })),
  } as unknown as JsonObject;
}

function response(output: JsonObject, estimatedUsd: number | null = 0.1) {
  return {
    output,
    contextSnapshotId: "context",
    provider: "anthropic",
    company: "anthropic",
    route: "anthropic-api",
    modelId: "test-model",
    providerRequestId: "request",
    structuredOutputSha256: "c".repeat(64),
    usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
    cost: { estimatedUsd },
  } satisfies ModelResponse<JsonObject>;
}

describe("measurePageFit", () => {
  it("finds a short draft within its two pages", () => {
    const measure = measurePageFit(draft(10), undefined);
    expect(measure).toMatchObject({ pages: 1, targetPages: 2, layoutName: "Modern", linesOver: 0 });
  });

  it("counts the pages of the rendered PDF and the lines past the target", () => {
    const fits = measurePageFit(draft(40), "two-page");
    const over = measurePageFit(draft(80), "two-page");
    expect(fits.pages).toBeLessThanOrEqual(2);
    expect(over.pages).toBeGreaterThan(2);
    expect(over.heightPt).toBeGreaterThan(fits.heightPt);
    expect(over.linesOver).toBeGreaterThan(pageFitMarginLines);
  });

  it("measures a one-page run in the Compact layout", () => {
    const measure = measurePageFit(draft(40), "one-page");
    expect(measure).toMatchObject({ targetPages: 1, layoutName: "Compact" });
    expect(measure.pages).toBeGreaterThan(1);
    expect(measure.linesOver).toBeGreaterThan(0);
  });
});

describe("authorPageFit", () => {
  it("gives each block its lines and keeps the role header and what the revision wrote", () => {
    const before = draft(80);
    const evidence = evidenceFor(81);
    const revised = draft(81, evidence);
    const pageFit = authorPageFit(revised, before, undefined);
    const blocks = blocksOf(revised);

    expect(pageFit.targetPages).toBe(2);
    expect(pageFit.pages).toBeGreaterThan(2);
    expect(pageFit.linesOver).toBe(measurePageFit(revised, undefined).linesOver);
    expect(pageFit.blocks.map(({ blockId }) => blockId)).toEqual(blocks.map(({ id }) => id));
    // The role header stays, and so does the one bullet the earlier draft did not hold.
    expect(pageFit.blocks[0]).toMatchObject({ keep: true, lines: 1 });
    expect(pageFit.blocks.at(-1)).toMatchObject({ keep: true, lines: 2 });
    expect(pageFit.blocks.slice(1, -1).every(({ keep, lines }) => !keep && lines === 2)).toBe(true);
  });

  it("keeps every line of the header", () => {
    const artifact = {
      sections: [
        {
          id: "header",
          title: "Header",
          kind: "header",
          order: 0,
          blocks: [{ id: "name", type: "paragraph", text: "Alex Example", claimIds: [] }],
        },
      ],
    } as unknown as DraftArtifact;
    expect(authorPageFit(artifact, artifact, undefined).blocks).toEqual([
      { blockId: "name", lines: 1, keep: true },
    ]);
  });
});

describe("usablePageFitEdits", () => {
  const artifact = draft(6);
  const blocks = blocksOf(artifact);
  const pageFit = authorPageFit(artifact, artifact, undefined);
  const id = (index: number) => blocks[index]?.id ?? "";
  const shorter = "Delivered platform capability number 2 for the payments group in 2021.";

  it("keeps a delete and a shorter replace of blocks that may go, without finding ids", () => {
    const edits = usablePageFitEdits(
      {
        edits: [
          { ...noEdit, op: "delete", blockId: id(1), findingIds: ["f-1"] },
          {
            ...noEdit,
            op: "replace",
            blockId: id(3),
            block: proposalBlock("bullet", shorter, "chunk-3"),
          },
        ],
      },
      artifact,
      pageFit,
    );
    expect(edits.map(({ op, blockId, findingIds }) => ({ op, blockId, findingIds }))).toEqual([
      { op: "delete", blockId: id(1), findingIds: [] },
      { op: "replace", blockId: id(3), findingIds: [] },
    ]);
  });

  it("leaves out an insert, an edit to a block that stays and a replace that is not shorter", () => {
    const edits = usablePageFitEdits(
      {
        edits: [
          { ...noEdit, op: "delete", blockId: id(0) },
          {
            ...noEdit,
            op: "insert",
            sectionId: artifact.sections[0]?.id ?? "",
            afterBlockId: id(2),
            block: proposalBlock("bullet", shorter, "chunk-3"),
          },
          {
            ...noEdit,
            op: "replace",
            blockId: id(4),
            block: proposalBlock("bullet", `${bulletText(3)} And more.`, "chunk-4"),
          },
        ],
      },
      artifact,
      pageFit,
    );
    expect(edits).toEqual([]);
  });

  it("gives none for a malformed patch", () => {
    expect(usablePageFitEdits({ edits: [] }, artifact, pageFit)).toEqual([]);
    expect(usablePageFitEdits({ sections: [] }, artifact, pageFit)).toEqual([]);
  });
});

describe("pageTargetFindings", () => {
  it("warns only when the draft runs past its target, without quoting the CV", () => {
    expect(pageTargetFindings(measurePageFit(draft(10), undefined))).toEqual([]);
    const measure = measurePageFit(draft(80), undefined);
    const [finding, ...rest] = pageTargetFindings(measure);
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({
      code: "page-target-exceeded",
      category: "format",
      severity: "warning",
    });
    expect(finding?.message).toContain(`runs to ${measure.pages} pages in the Modern layout`);
    expect(finding?.message).toContain(`about ${measure.linesOver} lines too many`);
    expect(finding?.message).not.toContain("Northwind");
  });
});

describe("fitRevisionToPageTarget", () => {
  function fit(
    artifact: DraftArtifact,
    answers: ((pageFit: AuthorPageFit, current: DraftArtifact) => JsonObject)[],
    extra: { remainingCostUsd?: number; firstCostUsd?: number | null; bullets?: number } = {},
  ) {
    const asked: AuthorPageFit[] = [];
    const result = fitRevisionToPageTarget({
      response: response({ edits: [] } as unknown as JsonObject, 0.2),
      artifact,
      before: artifact,
      pageTarget: undefined,
      ask: async (pageFit, current) => {
        asked.push(pageFit);
        const answer = answers.shift();
        if (answer === undefined) throw new Error("No queued answer.");
        return response(answer(pageFit, current));
      },
      patchInputs: {
        executionId: "execution-revision",
        context,
        retrievedEvidence: evidenceFor(extra.bullets ?? 80),
      },
      remainingCostUsd: extra.remainingCostUsd,
      firstCostUsd: extra.firstCostUsd === undefined ? 0.2 : extra.firstCostUsd,
    });
    return { asked, result };
  }

  it("asks nothing when the draft fits", async () => {
    const artifact = draft(10);
    const { asked, result } = fit(artifact, [], { bullets: 10 });
    const fitted = await result;
    expect(asked).toEqual([]);
    expect(fitted).toMatchObject({ artifact, cuts: 0 });
    expect(fitted.response.cost.estimatedUsd).toBe(0.2);
  });

  it("applies a cut that brings the draft within its pages and adds its bill", async () => {
    const artifact = draft(80);
    const { asked, result } = fit(artifact, [(_fit, current) => deletes(current, 40, 30)]);
    const fitted = await result;

    expect(asked).toHaveLength(1);
    expect(asked[0]?.linesOver).toBeGreaterThan(0);
    expect(fitted.cuts).toBe(1);
    // The request offered 30 deletes; only as many as two pages need are used (#3785).
    const removed = blocksOf(artifact).length - blocksOf(fitted.artifact).length;
    expect(removed).toBeGreaterThan(0);
    expect(removed).toBeLessThan(30);
    const oneBack = measurePageFit(draft(80 - removed + 1), undefined);
    expect(oneBack.pages).toBeGreaterThan(2);
    expect(fitted.measure.pages).toBeLessThanOrEqual(2);
    expect(pageTargetFindings(fitted.measure)).toEqual([]);
    expect(fitted.response.cost.estimatedUsd).toBeCloseTo(0.3);
    expect(fitted.response.usage.outputTokens).toBe(10);
  });

  it("asks again against the shortened draft while it is still over, at most twice", async () => {
    const artifact = draft(80);
    const cut = (_fit: AuthorPageFit, current: DraftArtifact) => deletes(current, 5, 2);
    const { asked, result } = fit(artifact, [cut, cut, cut]);
    const fitted = await result;

    expect(asked).toHaveLength(maximumPageFitRequests);
    expect(asked[1]?.blocks).toHaveLength((asked[0]?.blocks.length ?? 0) - 2);
    expect(asked[1]?.linesOver).toBeLessThan(asked[0]?.linesOver ?? 0);
    expect(fitted.cuts).toBe(2);
    expect(fitted.measure.pages).toBeGreaterThan(2);
    expect(pageTargetFindings(fitted.measure)).toHaveLength(1);
  });

  it("keeps the draft and the bill when a request offers no usable edit", async () => {
    const artifact = draft(80);
    const { asked, result } = fit(artifact, [(_fit, current) => deletes(current, 0, 1)]);
    const fitted = await result;

    expect(asked).toHaveLength(1);
    expect(fitted).toMatchObject({ artifact, cuts: 0 });
    expect(fitted.response.cost.estimatedUsd).toBeCloseTo(0.3);
  });

  it("keeps the draft when a request fails", async () => {
    const artifact = draft(80);
    const { result } = fit(artifact, []);
    const fitted = await result;
    expect(fitted).toMatchObject({ artifact, cuts: 0 });
    expect(fitted.response.cost.estimatedUsd).toBe(0.2);
  });

  it("starts no request the run's remaining budget cannot hold", async () => {
    const artifact = draft(80);
    const { asked, result } = fit(artifact, [(_fit, current) => deletes(current, 40, 30)], {
      remainingCostUsd: 0.5,
    });
    expect((await result).cuts).toBe(0);
    expect(asked).toEqual([]);

    const afforded = fit(artifact, [(_fit, current) => deletes(current, 40, 30)], {
      remainingCostUsd: 0.7,
    });
    expect((await afforded.result).cuts).toBe(1);
  });
});

describe("author prompt cli-author-v27", () => {
  const pageFit: AuthorPageFit = { targetPages: 2, pages: 3, linesOver: 9, blocks: [] };
  const prompt = (version: string, mode: "patch" | undefined, fit: AuthorPageFit | undefined) =>
    createAuthorAdjudicationPrompt(
      version,
      undefined,
      undefined,
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      mode,
      undefined,
      undefined,
      { words: 1_900, room: 1_700 },
      fit,
    );

  it("keeps v26's prompt for every request that is not a shortening request", () => {
    expect(prompt("cli-author-v27", undefined, undefined)).toEqual(
      prompt("cli-author-v26", undefined, undefined),
    );
    expect(prompt("cli-author-v27", "patch", undefined)).toEqual(
      prompt("cli-author-v26", "patch", undefined),
    );
  });

  it("ends a shortening request with its instructions and sends the measure, not a word count", () => {
    const patch = prompt("cli-author-v27", "patch", undefined);
    const shortening = prompt("cli-author-v27", "patch", pageFit);
    expect(shortening.systemPrompt).toBe(`${patch.systemPrompt}${pageFitInstructions}`);
    expect(shortening.callInstructions).toBe(`${patch.callInstructions}${pageFitInstructions}`);
    expect(shortening.providerInput.pageFit).toEqual(pageFit);
    expect(shortening.providerInput.draftLength).toBeUndefined();
    expect(patch.providerInput.draftLength).toEqual({ words: 1_900, room: 1_700 });
  });

  it("makes no shortening request on an earlier version or outside a patch", () => {
    expect(prompt("cli-author-v26", "patch", pageFit)).toEqual(
      prompt("cli-author-v26", "patch", undefined),
    );
    expect(prompt("cli-author-v27", undefined, pageFit)).toEqual(
      prompt("cli-author-v27", undefined, undefined),
    );
  });

  it("says what stays and that the request adds nothing", () => {
    expect(pageFitInstructions).toContain("A block with keep true stays exactly as it is");
    expect(pageFitInstructions).toContain("remove at least pageFit.linesOver lines in total");
    expect(pageFitInstructions).toContain("do not insert a block, and write no new fact");
  });
});
