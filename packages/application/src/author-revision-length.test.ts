import { describe, expect, it } from "vitest";

import { authorDraftLength, twoPageRoomWords } from "./author-revision-length.js";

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
