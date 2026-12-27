import { describe, expect, it } from "vitest";

import { typesetText } from "./index.js";

describe("French typography at export (#2317)", () => {
  it("holds French high punctuation and guillemets to their word", () => {
    expect(typesetText("Langues : français ; anglais ?", "fr")).toBe(
      "Langues\u00a0: français\u00a0; anglais\u00a0?",
    );
    expect(typesetText("« bonjour »", "fr")).toBe("«\u00a0bonjour\u00a0»");
    expect(typesetText("https://example.test/a:b", "fr")).toBe("https://example.test/a:b");
    expect(typesetText("Skills : TypeScript", "en")).toBe("Skills : TypeScript");
  });
});
