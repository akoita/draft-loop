import { describe, expect, it } from "vitest";

import { extractMetricKeys } from "./index.js";

describe("figures written the French way", () => {
  it("reads a figure the same in French and in English", () => {
    for (const [french, english] of [
      ["1 250 000 documents par mois", "1,250,000 documents a month"],
      ["45\u202f830 essais", "45,830 trials"],
      ["2,5 % des coûts", "2.5% of costs"],
    ] as const) {
      expect(extractMetricKeys(french).map((key) => key.replace("%", ""))).toEqual(
        extractMetricKeys(english).map((key) => key.replace("%", "")),
      );
    }
  });

  it("keeps an English thousand and separate numbers apart", () => {
    expect(extractMetricKeys("3,500 users")).toEqual(["3500"]);
    expect(extractMetricKeys("levels 1, 2 and 12 of 14")).toEqual(["1", "2", "12", "14"]);
  });
});
