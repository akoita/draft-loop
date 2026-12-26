import { describe, expect, it } from "vitest";

import { withFinishedText } from "./author-finished-text.js";
import { completeCvProposalIssues } from "./complete-cv.js";

const claim = (text: string) => ({ text, substantive: true, evidenceChunkIds: ["c1"] });
const proposal = (title: string, text: string, claims: readonly string[]) =>
  ({
    sections: [
      {
        title,
        kind: "alignment",
        blocks: [{ type: "paragraph", text, claims: claims.map(claim) }],
      },
    ],
  }) as never;

describe("the finished text of a draft", () => {
  it("gives the Core areas title the document's language", () => {
    const titled = (title: string, language: string) =>
      withFinishedText(proposal(title, "Python", ["Python"]), language).sections[0]?.title;

    expect(titled("Core areas", "fr")).toBe("Domaines de compétence");
    expect(titled("Core areas", "fr-CA")).toBe("Domaines de compétence");
    expect(titled("Core areas", "en")).toBe("Core areas");
    expect(titled("Atouts pour le poste", "fr")).toBe("Atouts pour le poste");
  });

  it("closes a line left on a comma, with the claim that ran into it", () => {
    const [block] =
      withFinishedText(
        proposal("Core areas", "API : back-ends en Python, interfaces React,", [
          "back-ends en Python",
          "interfaces React,",
        ]),
        "fr",
      ).sections[0]?.blocks ?? [];

    expect(block?.text).toBe("API : back-ends en Python, interfaces React");
    expect(block?.claims.map(({ text }) => text)).toEqual([
      "back-ends en Python",
      "interfaces React",
    ]);
  });

  it("writes the dates of a French CV in French, and leaves other words alone", () => {
    const line = (text: string, language = "fr") => {
      const [block] =
        withFinishedText(proposal("Core areas", text, [text]), language).sections[0]?.blocks ?? [];
      expect(block?.claims[0]?.text).toBe(block?.text);
      return block?.text;
    };

    expect(line("Northwind | Engineer | Jun 2024 to present, Paris")).toBe(
      "Northwind | Engineer | juin 2024 à présent, Paris",
    );
    expect(line("Globex | Engineer | Sept. 2018 to December 2019")).toBe(
      "Globex | Engineer | septembre 2018 à décembre 2019",
    );
    expect(line("Université de Northwind, 2008 to 2009")).toBe(
      "Université de Northwind, 2008 à 2009",
    );
    expect(line("Cloud Basics, 22 July 2026")).toBe("Cloud Basics, 22 juillet 2026");
    expect(line("Road to 2030, avec May Smith")).toBe("Road to 2030, avec May Smith");
    expect(line("Northwind | Jun 2024 to present", "en")).toBe("Northwind | Jun 2024 to present");
  });

  it("keeps French dates that the English evidence supports when the line is checked again", () => {
    const evidence = ["Northwind | Engineer | Jan 2020 to present", "Cloud Basics, 22 July 2026"];
    const chunks = evidence.map((text, rank) => ({
      id: `c${rank}`,
      workspaceId: "w",
      sourceId: "s",
      ordinal: rank,
      lineStart: rank + 1,
      lineEnd: rank + 1,
      checksum: "a".repeat(64),
      text,
      rank,
    }));
    const sections = evidence.map((text, rank) => ({
      title: "Expérience",
      kind: "experience",
      blocks: [
        {
          type: "paragraph",
          text,
          claims: [{ text, substantive: true, evidenceChunkIds: [`c${rank}`] }],
        },
      ],
    }));
    const french = withFinishedText({ sections } as never, "fr");

    expect(french.sections[0]?.blocks[0]?.text).toContain("janvier 2020 à présent");
    expect(completeCvProposalIssues(french, chunks)).toEqual([]);
  });

  it("keeps a line that is already closed as the writer wrote it", () => {
    const closed = proposal("Core areas", "Python (FastAPI).", ["Python"]);
    expect(withFinishedText(closed, "en")).toEqual(closed);
  });
});
