import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import { type AuthorArtifactProposal, authorArtifactProposalSchema } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { groundAuthorProposal } from "./author-grounded-filter.js";
import { shortenedInPlace } from "./author-grounded-shorten.js";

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
  chunk("role", "## Northwind Freight | Senior Backend Engineer | Jun 2022 to Jun 2024, Paris", 1),
  chunk(
    "work",
    "Built the billing service in TypeScript and NestJS. Added a Playwright suite run in CI.",
    2,
  ),
  chunk("other", "Wrote release notes for the mobile team.", 3),
];

type Claim = readonly [text: string, cite: string];

function line(text: string, claims: readonly Claim[]) {
  return {
    type: "bullet" as const,
    text,
    claims: claims.map(([claim, cite]) => ({
      text: claim,
      substantive: true,
      evidenceChunkIds: [cite],
    })),
  };
}

function proposal(experience: readonly ReturnType<typeof line>[]): AuthorArtifactProposal {
  return authorArtifactProposalSchema.parse({
    sections: [
      {
        title: "Summary",
        kind: "summary",
        blocks: [
          line("Backend engineer building TypeScript services since 2019.", [
            ["Backend engineer building TypeScript services since 2019.", "summary"],
          ]),
        ],
      },
      { title: "Experience", kind: "experience", blocks: experience },
    ],
  });
}

function experienceOf(input: AuthorArtifactProposal) {
  const result = groundAuthorProposal(input, evidence);
  if ("failed" in result) throw new Error(result.reason);
  return { result, blocks: result.proposal.sections[1]?.blocks ?? [] };
}

describe("a claim cited to the wrong passage", () => {
  it("keeps the employer of a role header when the header's own passage names it", () => {
    const header = "Senior Backend Engineer | Northwind Freight | Jun 2022 to Jun 2024, Paris";
    const { result, blocks } = experienceOf(
      proposal([
        line(header, [
          ["Senior Backend Engineer", "role"],
          ["Northwind Freight", "other"],
          ["Jun 2022 to Jun 2024", "role"],
          ["Paris", "role"],
        ]),
      ]),
    );

    expect(blocks.map(({ text }) => text)).toEqual([header]);
    expect(blocks[0]?.claims[1]?.evidenceChunkIds).toEqual(["role", "other"]);
    expect(result.shortenedBlocks).toBe(0);
    expect(result.removedBlocks).toBe(0);
  });

  it("still drops a claim no passage of its line supports", () => {
    const { result, blocks } = experienceOf(
      proposal([
        line("Senior Backend Engineer | Globex | Jun 2022 to Jun 2024, Paris", [
          ["Senior Backend Engineer", "role"],
          ["Globex", "other"],
          ["Jun 2022 to Jun 2024", "role"],
          ["Paris", "role"],
        ]),
      ]),
    );

    expect(blocks.map(({ text }) => text)).toEqual([
      "Senior Backend Engineer | Jun 2022 to Jun 2024, Paris",
    ]);
    expect(result.shortenedBlocks).toBe(1);
  });
});

describe("a cut claim that ended its sentence (#4168)", () => {
  const first = "Built the billing service in TypeScript";
  const next = "Added a Playwright suite run in CI";

  it.each([
    ["a full stop", `${first}, saved Globex 40 percent. ${next}.`, `${first}. ${next}.`],
    ["a question mark", `${first}, saved Globex 40 percent? ${next}.`, `${first}? ${next}.`],
    ["a semicolon", `${first}, saved Globex 40 percent; ${next}.`, `${first}, ${next}.`],
    ["a comma", `${first}, saved Globex 40 percent, ${next}.`, `${first}, ${next}.`],
  ])("joins what it leaves after %s", (_, text, expected) => {
    const { blocks } = experienceOf(
      proposal([
        line(text, [
          [first, "work"],
          ["saved Globex 40 percent", "work"],
          [next, "work"],
        ]),
      ]),
    );

    expect(blocks.map((block) => block.text)).toEqual([expected]);
  });

  it("keeps the sentence end after two cuts in a row", () => {
    const { blocks } = experienceOf(
      proposal([
        line(`${first}, saved Globex 40 percent, hired Initech. ${next}.`, [
          [first, "work"],
          ["saved Globex 40 percent", "work"],
          ["hired Initech", "work"],
          [next, "work"],
        ]),
      ]),
    );

    expect(blocks.map((block) => block.text)).toEqual([`${first}. ${next}.`]);
  });
});

describe("a shortened line", () => {
  it("keeps the writer's order and punctuation whatever the order of its claims", () => {
    const { blocks } = experienceOf(
      proposal([
        line(
          "Built the billing service in TypeScript and NestJS, cut costs by 40 percent, and added a Playwright suite run in CI.",
          [
            ["added a Playwright suite run in CI", "work"],
            ["cut costs by 40 percent", "work"],
            ["Built the billing service in TypeScript and NestJS", "work"],
          ],
        ),
      ]),
    );

    expect(blocks.map(({ text }) => text)).toEqual([
      "Built the billing service in TypeScript and NestJS, added a Playwright suite run in CI.",
    ]);
  });

  it("cuts only the wording the evidence does not support", () => {
    const { result, blocks } = experienceOf(
      proposal([
        line("Built the billing service in TypeScript and NestJS for Globex.", [
          ["TypeScript and NestJS", "work"],
          ["Built the billing service", "work"],
        ]),
      ]),
    );

    expect(blocks.map(({ text }) => text)).toEqual([
      "Built the billing service in TypeScript and NestJS",
    ]);
    expect(result.shortenedBlocks).toBe(1);
  });

  it("prints a claim that sits inside another one once (#4099)", () => {
    const block = line("Coordinated infrastructure and business teams, cut costs by 40 percent.", [
      ["Coordinated infrastructure and business teams", "work"],
      ["business", "work"],
      ["cut costs by 40 percent", "work"],
      ["business teams", "work"],
    ]);

    expect(shortenedInPlace(block, new Set([2]))?.text).toBe(
      "Coordinated infrastructure and business teams",
    );
    // Dropping the wider claim keeps only the words the kept ones hold.
    expect(shortenedInPlace(block, new Set([0, 2]))?.text).toBe("business teams");
  });

  it("leaves the joined form to the caller when a claim is not in the text", () => {
    const block = line("Built the billing service.", [["Shipped billing", "work"]]);

    expect(shortenedInPlace(block, new Set())).toBeUndefined();
  });
});
