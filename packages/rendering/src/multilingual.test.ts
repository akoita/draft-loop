import { describe, expect, it } from "vitest";

import { frenchTypography } from "./language-conventions.js";

describe("French typography at export (#2317)", () => {
  it("holds French high punctuation and guillemets to their word", () => {
    expect(frenchTypography("Langues : français ; anglais ?")).toBe(
      "Langues\u00a0: français\u00a0; anglais\u00a0?",
    );
    expect(frenchTypography("« bonjour »")).toBe("«\u00a0bonjour\u00a0»");
    expect(frenchTypography("https://example.test/a:b")).toBe("https://example.test/a:b");
  });
});
