import type { CandidateKnowledgeLexicalChunkInput } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { heldBackPassages } from "./held-back-passages.js";

// Fictional text only.
const chunk = (text: string, lineStart: number, ordinal: number) =>
  ({
    text,
    lineStart,
    lineEnd: lineStart + text.split("\n").length - 1,
    ordinal,
  }) as unknown as CandidateKnowledgeLexicalChunkInput;

const source = [
  chunk("Left Acme when the\nParis office closed.", 1, 0),
  chunk("Fixed-term contract", 5, 1),
  chunk("LEFT ACME when the Paris  office closed.", 9, 2),
];

describe("heldBackPassages", () => {
  it("finds every place the words occur, whatever the case, spacing and line breaks", () => {
    const quotes = [{ text: "Left Acme when the Paris office closed.", sameSource: false }];
    expect(heldBackPassages(source, quotes)).toEqual([
      { first: 1, last: 2 },
      { first: 9, last: 9 },
    ]);
  });

  it("looks for a short quote only in another version of the file it was read from", () => {
    const text = "Fixed-term contract";
    expect(heldBackPassages(source, [{ text, sameSource: false }])).toEqual([]);
    expect(heldBackPassages(source, [{ text, sameSource: true }])).toEqual([{ first: 5, last: 5 }]);
  });
});
