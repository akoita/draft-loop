import { describe, expect, it } from "vitest";

import { factIdFrom, factOrigin } from "./fact-origin.js";

describe("what added a fact", () => {
  it("reads the origin back from the id, and none from any other fact", () => {
    expect(factOrigin(factIdFrom("repository", "ab12"))).toBe("repository");
    expect(factOrigin(factIdFrom("note", "ab12"))).toBe("note");
    expect(factOrigin("fact-notebook")).toBeUndefined();
  });
});
