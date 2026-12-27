import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import type { CriticRequest } from "@draft-loop/orchestrator";
import type { JsonObject, ModelRequest, ModelResponse } from "@draft-loop/providers";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { buildAuthorArtifact } from "../author-output.js";
import { createRecordedCriticAgent } from "../run-critic-agent.js";
import { printedPages } from "./printed-pages.js";
import { reviewFindings } from "./recruiter-review.js";
import { reviewedLines } from "./recruiter-review-agent.js";

// An invented career.
const texts = [
  "Nadia Example",
  "Wrote a pricing service in Kotlin.",
  "Kept a parser tidy in an own project.",
];
const chunk = ({ id, text }: { id: string; text: string }, ordinal: number) =>
  ({
    id: `chunk-${id}`,
    workspaceId: "workspace",
    sourceId: "source",
    ordinal,
    lineStart: ordinal + 1,
    lineEnd: ordinal + 1,
    checksum: "b".repeat(64),
    text,
    rank: ordinal,
  }) as ScoredEvidenceChunk;
const cv = (lines: readonly string[]): DraftArtifact =>
  buildAuthorArtifact({
    proposal: {
      sections: [
        {
          title: "Experience",
          kind: "experience",
          blocks: lines.map((text, index) => ({
            type: index === 0 ? "paragraph" : "bullet",
            text,
            claims: [{ text, substantive: true, evidenceChunkIds: [`chunk-${index}`] }],
          })),
        },
      ],
    },
    executionId: "execution",
    context: {
      language: "en",
      evidenceManifest: [{ id: "source", path: "resume.md", checksum: "a".repeat(64) }],
    } as unknown as Parameters<typeof buildAuthorArtifact>[0]["context"],
    retrievedEvidence: lines.map((text, ordinal) => chunk({ id: String(ordinal), text }, ordinal)),
    createdAt: "2026-10-01T00:00:00.000Z",
  });
const artifact = cv(texts);
const blockIds = artifact.sections[0]?.blocks.map(({ id }) => id) ?? [];
const claimIds = artifact.claims.map(({ id }) => id);
const passages = [
  { id: "E1", text: "Led the recovery of a failed\nbilling release at Northwind." },
  { id: "E2", text: "Wrote a pricing service in Kotlin, piloted by two analysts." },
];
const point = (extra: JsonObject): JsonObject => ({
  kind: "missing-proof",
  line: "",
  problem: "The job is about incidents and none shows.",
  action: "State the recovery under Northwind.",
  proof: "",
  source: "",
  makeRoom: "",
  addsWeakness: false,
  blocking: false,
  ...extra,
});
const found = (...points: JsonObject[]) =>
  reviewFindings({ points }, reviewedLines(artifact), passages);

describe("the recruiter's points", () => {
  it("quotes the proof a passage holds and names the line that makes room", () => {
    const [finding] = found(
      point({ proof: "recovery of a failed billing release", source: "E1", makeRoom: "L3" }),
    );
    expect(finding).toMatchObject({ code: "recruiter-missing-proof", severity: "warning" });
    expect(finding?.message).toContain(
      'Your evidence says: "recovery of a failed billing release"',
    );
    expect(finding?.message).toContain("Kept a parser tidy");
  });

  it("never shows a quote no passage holds, and does not block on it", () => {
    const [finding] = found(
      point({ kind: "wrong-fact", line: "L2", proof: "used by 900 analysts", blocking: true }),
    );
    expect(finding).toMatchObject({ severity: "warning", claimId: claimIds[1] });
    expect(finding?.message).not.toContain("900");
  });

  it("blocks on a contradicted fact and on what the reviewer would not send", () => {
    const findings = found(
      point({ kind: "wrong-fact", line: "L2", proof: "piloted by two analysts", source: "E2" }),
      point({ kind: "opening", line: "L1", blocking: true }),
    );
    expect(findings.map(({ severity }) => severity)).toEqual(["error", "error"]);
    expect(findings[1]).toMatchObject({ sectionId: artifact.sections[0]?.id });
  });

  it("drops a point that would have the CV state a weakness, but still corrects a fact", () => {
    const findings = found(
      point({ addsWeakness: true, blocking: true }),
      point({
        kind: "wrong-fact",
        line: "L2",
        proof: "piloted by two analysts",
        source: "E2",
        addsWeakness: true,
      }),
      point({ kind: "weak-line", line: "L3" }),
    );
    expect(findings.map(({ code }) => code)).toEqual([
      "recruiter-wrong-fact",
      "recruiter-weak-line",
    ]);
  });

  it("keeps the first five points and accepts none", () => {
    expect(found(...Array.from({ length: 7 }, () => point({})))).toHaveLength(5);
    expect(found()).toEqual([]);
  });
});

describe("the CV as printed", () => {
  it("gives each page its own lines, in order", () => {
    const pages = printedPages(
      cv(
        Array.from(
          { length: 90 },
          (_, index) =>
            `Line number ${index} of a career long enough to take more than one line of print on the page, whatever the layout, and to fill two pages.`,
        ),
      ),
      undefined,
    );
    expect(pages.length).toBeGreaterThan(1);
    expect(pages[0]?.join(" ")).toContain("Line number 0 ");
    expect(pages.at(-1)?.join(" ")).toContain("Line number 89 ");
    expect(pages.flat().filter((line) => line.includes("Line number"))).toHaveLength(90);
  });
});

describe("the recruiter's review as the run's critic", () => {
  const context = {
    id: "context",
    language: "en",
    evidenceManifest: [{ id: "source", path: "resume.md", checksum: "a".repeat(64) }],
    requirements: [{ id: "requirement", text: "Kotlin" }],
    outputConstraints: { format: "pdf", requiredSections: [] },
    modelConfiguration: {
      author: { company: "anthropic", modelId: "writer", promptTemplateVersion: "cli-author-v28" },
      critic: { company: "openai", modelId: "reader", promptTemplateVersion: "cli-critic-v12" },
    },
  } as unknown as ContextSnapshot;
  const review = async (output: JsonObject) => {
    const requests: ModelRequest<JsonObject>[] = [];
    const deps = {
      promptContext: context,
      dataPolicy: () => ({}),
      createAdapter: async () => ({
        execute: async (request: ModelRequest<JsonObject>) => {
          requests.push(request);
          return {
            output,
            contextSnapshotId: "context",
            provider: "openai",
            company: "openai",
            route: "openai-api",
            modelId: "reader",
            providerRequestId: "request",
            structuredOutputSha256: "c".repeat(64),
            usage: { inputTokens: 10, outputTokens: 1, totalTokens: 11 },
            cost: { estimatedUsd: 0.1 },
          } as unknown as ModelResponse<JsonObject>;
        },
      }),
    } as unknown as Parameters<typeof createRecordedCriticAgent>[3];
    const critic = createRecordedCriticAgent(
      context,
      { company: "openai", modelId: "reader" },
      undefined,
      deps,
      true,
    );
    const execution = await critic.execute({
      executionId: "execution",
      runId: "run",
      round: 1,
      context,
      artifact,
      deterministicFindings: [],
      coverageJudgementRequests: [
        { requirementId: "requirement", candidateBlockIds: [blockIds[1]] },
      ],
      retrievedEvidence: passages.map(chunk),
    } as unknown as CriticRequest);
    return { requests, execution };
  };

  it("reads the printed CV in one call and returns findings and verdicts on the draft's ids", async () => {
    const { requests, execution } = await review({
      points: [point({ kind: "weak-line", line: "L3" })],
      coverageJudgements: [
        {
          requirementId: "requirement",
          verdict: "satisfied",
          citedBlockIds: ["L2"],
          rationale: "It names Kotlin.",
        },
      ],
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.input).toMatchObject({
      lines: [{ id: "L1" }, { id: "L2", text: texts[1] }, { id: "L3" }],
      coverageJudgementRequests: [{ candidates: [{ blockId: "L2" }] }],
      retrievedEvidence: [{ id: "E1" }, { id: "E2" }],
    });
    expect(JSON.stringify(requests[0]?.input.printedPages)).toContain("Kotlin");
    expect(execution.output).toMatchObject({
      findings: [{ code: "recruiter-weak-line", claimId: claimIds[2] }],
      coverageJudgements: [{ requirementId: "requirement", citedBlockIds: [blockIds[1]] }],
    });
  });

  it("fails with its bill when the answer cannot be used", async () => {
    await expect(review({ points: "none", coverageJudgements: [] })).rejects.toMatchObject({
      retryable: true,
      billed: { cost: { estimatedUsd: 0.1 } },
    });
  });
});
