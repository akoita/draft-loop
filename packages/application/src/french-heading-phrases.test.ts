import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type { AuthorArtifactProposal, DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { withFinishedRoleLines, withFinishedText } from "./author-finished-text.js";
import { completeCvProposalIssues } from "./complete-cv.js";
import { roleHeaderIndex } from "./role-header-match.js";

function headings(lines: readonly string[], type = "paragraph"): AuthorArtifactProposal {
  return {
    sections: [
      {
        title: "Expérience",
        kind: "experience",
        blocks: lines.map((text) => ({
          type,
          text,
          claims: [{ text, substantive: true, evidenceChunkIds: ["c1"] }],
        })),
      },
    ],
  } as AuthorArtifactProposal;
}

const finished = (line: string, language = "fr", type?: string) =>
  withFinishedText(headings([line], type), language).sections[0]?.blocks[0];

describe("job headings of a French CV (#4169)", () => {
  it.each([
    [
      "Northwind, assignment at Globex Bank | Senior Engineer | May 2015 to May 2018, Paris",
      "Northwind, mission chez Globex Bank | Senior Engineer | mai 2015 à mai 2018, Paris",
    ],
    [
      "Independent | Systems and protocol R&D | Jun 2024 to present, Paris",
      "Activité indépendante | Systems and protocol R&D | juin 2024 à présent, Paris",
    ],
    ["Independent Press | Engineer | 2012 to 2014", "Independent Press | Engineer | 2012 à 2014"],
  ])("writes “%s” in French", (line, expected) => {
    const block = finished(line);

    expect(block?.text).toBe(expected);
    expect(block?.claims[0]?.text).toBe(expected);
  });

  it("leaves an English CV and the lines under a heading alone", () => {
    const line = "Independent | Engineer | 2012 to 2014";
    expect(finished(line, "en")?.text).toBe(line);

    const bullet = "Won a second assignment at Globex in 2016";
    expect(finished(bullet, "fr", "bullet")?.text).toBe(bullet);
  });

  it("still finds the profile's job under its French heading", () => {
    const range = { start: { year: 2015 }, end: { year: 2018 } } as never;
    const role = { role: "Engineer", employer: "Northwind, assignment at Globex Bank", range };
    const own = { role: "Founder", employer: "Independent", range };
    const blocks = [
      { type: "paragraph", text: "Activité indépendante | Founder | 2015 à 2018" },
      { type: "paragraph", text: "Northwind, mission chez Globex Bank | Engineer | 2015 à 2018" },
    ];

    expect(roleHeaderIndex(blocks, role, [own, role])).toBe(1);
    expect(roleHeaderIndex(blocks, own, [own, role])).toBe(0);
  });

  it("stays grounded when a revision reads its own heading again", () => {
    const line = "Independent | Engineer, assignment at Globex Bank | Jun 2024 to present, Paris";
    const evidence = [
      { id: "c1", text: line, sourceId: "s", workspaceId: "w", rank: 0 },
    ] as unknown as readonly ScoredEvidenceChunk[];

    expect(completeCvProposalIssues(withFinishedText(headings([line]), "fr"), evidence)).toEqual(
      [],
    );
  });

  it("writes a role line the app restored in French, and its claim with it", () => {
    const text = "Engineer, Northwind, assignment at Globex Bank | Jun 2024 to present";
    const block = { id: "role-added-1", type: "paragraph", text, claimIds: ["claim-1"] };
    const draft = {
      language: "fr",
      sections: [{ id: "s1", title: "Expérience", kind: "experience", order: 0, blocks: [block] }],
      claims: [{ id: "claim-1", text, sectionId: "s1", blockId: "role-added-1" }],
    } as unknown as DraftArtifact;

    const result = withFinishedRoleLines(draft, "role-added-");
    const expected = "Engineer, Northwind, mission chez Globex Bank | juin 2024 à présent";
    expect(result.sections[0]?.blocks[0]?.text).toBe(expected);
    expect(result.claims[0]?.text).toBe(expected);
    expect(withFinishedRoleLines({ ...draft, language: "en" }, "role-added-")).toEqual({
      ...draft,
      language: "en",
    });
  });
});
