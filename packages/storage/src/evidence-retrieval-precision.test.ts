import { describe, expect, it } from "vitest";

import { evidenceQueryTerms } from "./evidence-retrieval-precision.js";

describe("evidence retrieval precision", () => {
  it("bounds, normalizes, de-duplicates, and removes query stop words", () => {
    const noise = Array.from({ length: 60 }, (_, index) => `Term${index}`).join(" ");
    const terms = evidenceQueryTerms(`The TYPESCRIPT typescript ${noise}`);
    expect(terms).toHaveLength(48);
    expect(terms.slice(0, 3)).toEqual(["typescript", "term0", "term1"]);
  });
});
