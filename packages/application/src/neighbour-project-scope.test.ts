import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import { type AuthorArtifactProposal, authorArtifactProposalSchema } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { filterGroundedAuthorProposal } from "./author-grounded-filter.js";
import { completeCvProposalIssues } from "./complete-cv.js";

/*
 * Two projects under one employer often stand side by side in a career document (#4171). What
 * belongs to the first must not be credited to the second.
 */

const orders =
  "Order tracking at Northwind: streamed parcel events through Kafka and cut lookup time by 40 percent.";
const billing =
  "Billing portal at Northwind: built the invoice screens in React and tested them with accountants.";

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

function proposal(text: string, cite: string): AuthorArtifactProposal {
  const claims = [{ text, substantive: true, evidenceChunkIds: [cite] }];
  return authorArtifactProposalSchema.parse({
    sections: [{ title: "Projects", kind: "projects", blocks: [{ type: "bullet", text, claims }] }],
  });
}

const borrowed = [
  [
    "figure",
    "Billing portal: built the invoice screens in React and cut lookup time by 40 percent.",
  ],
  ["technology", "Billing portal: built the invoice screens in React and Kafka."],
] as const;

describe("two projects under one employer", () => {
  const evidence = [chunk("orders", orders, 0), chunk("billing", billing, 1)];

  it.each(borrowed)("refuses a %s of the first project on the second", (_, text) => {
    expect(completeCvProposalIssues(proposal(text, "billing"), evidence)).not.toEqual([]);
    const kept = filterGroundedAuthorProposal(proposal(text, "billing"), evidence);
    expect(JSON.stringify(kept?.proposal ?? "")).not.toMatch(/40 percent|Kafka/u);
  });

  it("accepts each project's own facts", () => {
    for (const [text, cite] of [
      ["Billing portal: built the invoice screens in React.", "billing"],
      ["Order tracking: streamed parcel events through Kafka.", "orders"],
    ] as const) {
      expect(completeCvProposalIssues(proposal(text, cite), evidence)).toEqual([]);
    }
  });

  // Known gap (#4174): the check reads the whole cited passage, so a neighbour's fact passes.
  it.fails.each(borrowed)("refuses a %s borrowed within one passage", (_, text) => {
    const one = [chunk("both", `${orders}\n${billing}`, 0)];
    expect(completeCvProposalIssues(proposal(text, "both"), one)).not.toEqual([]);
  });
});
