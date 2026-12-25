import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import { authorArtifactProposalSchema } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { groundAuthorProposal } from "./author-grounded-filter.js";
import {
  omittedRequiredSectionFindings,
  omittedRequiredSections,
} from "./author-omitted-required-sections.js";

function chunk(id: string, text: string, rank: number): ScoredEvidenceChunk {
  return {
    id,
    workspaceId: "workspace-1",
    sourceId: "source-1",
    ordinal: rank,
    lineStart: rank + 1,
    lineEnd: rank + 1,
    checksum: "a".repeat(64),
    text,
    rank,
  };
}

const evidence = [
  chunk("summary", "Backend engineer building TypeScript services since 2019.", 0),
  chunk("work", "Reduced processing time by 25 percent at Northwind Freight in 2021.", 1),
  chunk("degree", "Education: MSc in Computer Science, Example University, 2012.", 2),
];

function block(text: string, cite: string) {
  return {
    type: "bullet" as const,
    text,
    claims: [{ text, substantive: true, evidenceChunkIds: [cite] }],
  };
}

const summary = {
  title: "Summary",
  kind: "summary",
  blocks: [block("Backend engineer building TypeScript services since 2019.", "summary")],
};
const groundedWork = block("Reduced processing time by 25 percent.", "work");
const inventedWork = block("Reduced processing time by 60 percent.", "work");

function proposal(experience: readonly ReturnType<typeof block>[]) {
  return authorArtifactProposalSchema.parse({
    sections: [summary, { title: "Experience", kind: "experience", blocks: experience }],
  });
}

describe("omittedRequiredSections", () => {
  it("names a required section the proposal lacks when the evidence supports it", () => {
    expect(omittedRequiredSections(proposal([groundedWork]), ["Education"], evidence)).toEqual([
      "Education",
    ]);
  });

  it("names nothing when the section is written or the evidence does not support it", () => {
    expect(omittedRequiredSections(proposal([groundedWork]), ["Experience"], evidence)).toEqual([]);
    expect(
      omittedRequiredSections(proposal([groundedWork]), ["Education"], evidence.slice(0, 2)),
    ).toEqual([]);
  });
});

describe("a proposal that leaves out a required section", () => {
  it("is kept whole and names the section", () => {
    const input = proposal([groundedWork]);

    expect(groundAuthorProposal(input, evidence, ["Experience", "Education"])).toEqual({
      proposal: input,
      removedBlocks: 0,
      shortenedBlocks: 0,
      omittedRequiredSections: ["Education"],
      replacedHeaders: 0,
      lostHeaders: new Map(),
    });
  });

  it("still repairs its ungrounded blocks", () => {
    const result = groundAuthorProposal(proposal([groundedWork, inventedWork]), evidence, [
      "Experience",
      "Education",
    ]);

    expect(result).toMatchObject({ removedBlocks: 1, omittedRequiredSections: ["Education"] });
    expect("failed" in result ? [] : result.proposal.sections[1]?.blocks).toHaveLength(1);
  });

  it("still fails when a repair would empty another required section", () => {
    expect(
      groundAuthorProposal(proposal([inventedWork]), evidence, ["Experience", "Education"]),
    ).toEqual({ failed: true, reason: expect.stringMatching(/^required_section/u) });
  });
});

describe("omittedRequiredSectionFindings", () => {
  it("reports one blocking finding per section and nothing for none", () => {
    expect(omittedRequiredSectionFindings([])).toEqual([]);
    expect(omittedRequiredSectionFindings(["Education"])).toEqual([
      {
        code: "required-section-evidence-omitted",
        category: "coverage",
        severity: "error",
        message:
          "The draft leaves out the Education section although your career evidence supports it. Request a revision to add it.",
      },
    ]);
  });
});
