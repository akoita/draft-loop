import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { withPolishedLines } from "./author-line-polish.js";

// Fictional lines only.
const draftOf = (language: string, kind: string, title: string, texts: readonly string[]) =>
  ({
    language,
    sections: [
      {
        id: "s1",
        kind,
        title,
        blocks: texts.map((text, index) => ({ id: `b${index}`, type: "bullet", text })),
      },
    ],
    claims: texts.map((text, index) => ({ id: `c${index}`, blockId: `b${index}`, text })),
  }) as unknown as DraftArtifact;
const linesOf = (draft: DraftArtifact) => draft.sections[0]?.blocks.map(({ text }) => text);

describe("polished lines (#4099)", () => {
  it("drops a heading repeated as the first line's label, in the line and its claim", () => {
    const draft = withPolishedLines(
      draftOf("en", "education", "Education", ["Education: MSc, Example University", "BSc: 2008"]),
    );
    expect(linesOf(draft)).toEqual(["MSc, Example University", "BSc: 2008"]);
    expect(draft.claims.map(({ text }) => text)).toEqual(linesOf(draft));
  });

  it("replaces a possessive about the candidate in an English CV only", () => {
    const text = "Shipped the tool before the end of his internship";
    const draft = withPolishedLines(draftOf("en", "experience", "Experience", [text]));
    expect(linesOf(draft)).toEqual(["Shipped the tool before the end of the internship"]);
    const french = draftOf("fr", "experience", "Expérience", [text]);
    expect(withPolishedLines(french)).toBe(french);
  });

  it("leaves other labels, a bare heading and the header alone", () => {
    for (const draft of [
      draftOf("en", "skills", "Skills", ["Languages: Go, SQL"]),
      draftOf("en", "skills", "Skills", ["Skills:"]),
      draftOf("en", "header", "His Works", ["His Works: a person's name"]),
    ]) {
      expect(withPolishedLines(draft)).toBe(draft);
    }
  });
});
