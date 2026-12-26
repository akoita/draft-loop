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

  it("reads an amount the same with its currency before or after", () => {
    for (const [french, english] of [
      ["une levée de 2,5 M$ annoncée", "a $2.5M round announced"],
      ["un budget de 2,5 M€", "a €2.5M budget"],
      ["3 Md€ d'encours", "€3B of assets"],
      ["1 250 000 € par an", "€1,250,000 a year"],
      ["40 k€", "€40k"],
    ] as const) {
      expect(extractMetricKeys(french)).toEqual(extractMetricKeys(english));
    }
  });

  it("keeps two amounts of different size or currency apart", () => {
    expect(extractMetricKeys("2,5 M$")).not.toEqual(extractMetricKeys("$25M"));
    expect(extractMetricKeys("2,5 M$")).not.toEqual(extractMetricKeys("$2.5B"));
    expect(extractMetricKeys("from 5 $3.6M rounds")).toEqual(["5", "currency:3.6m"]);
  });

  it("keeps an English thousand and separate numbers apart", () => {
    expect(extractMetricKeys("3,500 users")).toEqual(["3500"]);
    expect(extractMetricKeys("levels 1, 2 and 12 of 14")).toEqual(["1", "2", "12", "14"]);
  });
});
