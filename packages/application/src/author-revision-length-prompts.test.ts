import { describe, expect, it } from "vitest";

import { createAuthorAdjudicationPrompt } from "./author-adjudication.js";
import {
  authorDraftLength,
  draftLengthInstructions,
  positiveScopeInstructions,
  revisionLengthGuidance,
  twoPageRoomWords,
} from "./author-revision-length-prompts.js";
import { singlePrecedenceSentence } from "./author-single-limit-prompts.js";

const draft = {
  sections: [
    { blocks: [{ text: "Platform engineer  with deep\nreliability focus." }] },
    { blocks: [{ text: "Led the platform migration." }, { text: "  " }] },
  ],
} as unknown as Parameters<typeof authorDraftLength>[0];

describe("authorDraftLength", () => {
  it("counts the words of every block against the two-page room", () => {
    expect(authorDraftLength(draft, undefined)).toEqual({ words: 10, room: twoPageRoomWords });
    expect(authorDraftLength(draft, "two-page")).toEqual({ words: 10, room: 1_700 });
  });

  it("gives none for a first draft or a one-page run", () => {
    expect(authorDraftLength(null, undefined)).toBeUndefined();
    expect(authorDraftLength(draft, "one-page")).toBeUndefined();
  });
});

describe("author prompt cli-author-v26", () => {
  const v25 = createAuthorAdjudicationPrompt("cli-author-v25", undefined).systemPrompt;
  const v26 = createAuthorAdjudicationPrompt("cli-author-v26", undefined).systemPrompt;

  it("adds its two rules to v25, before the closing precedence sentence", () => {
    expect(v26).toBe(
      v25.replace(
        singlePrecedenceSentence,
        `${positiveScopeInstructions}${draftLengthInstructions}${singlePrecedenceSentence}`,
      ),
    );
    expect(v25).not.toContain("draftLength");
    expect(v25).not.toContain("in positive words");
  });

  it("lets a revision above its room cut the least relevant blocks, never a finding's answer", () => {
    expect(v26).toContain("the revision must end shorter than it started");
    expect(v26).toContain("In a patch these cuts are edits too");
    expect(v26).toContain("Never cut a block an accepted finding asks for");
  });

  it("states a limited scope in positive words and never widens a claim", () => {
    expect(v26).toContain("such as on staging, self-hosted or as a prototype");
    expect(v26).toContain("Do not add a clause about what is not yet built");
    expect(v26).toContain("This never allows a claim wider than its evidence.");
  });

  it("refuses guidance that no longer ends with the precedence sentence", () => {
    expect(() => revisionLengthGuidance("Some guidance.")).toThrow(/cli-author-v26/u);
  });

  it("sends the draft's length only from v26, and only when one is given", () => {
    const length = { words: 2_068, room: twoPageRoomWords };
    const input = (version: string, draftLength?: typeof length) =>
      createAuthorAdjudicationPrompt(
        version,
        undefined,
        undefined,
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        "patch",
        undefined,
        undefined,
        draftLength,
      ).providerInput;
    expect(input("cli-author-v26", length).draftLength).toEqual(length);
    expect(input("cli-author-v26")).not.toHaveProperty("draftLength");
    expect(input("cli-author-v25", length)).not.toHaveProperty("draftLength");
  });
});
