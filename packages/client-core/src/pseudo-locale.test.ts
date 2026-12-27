import { describe, expect, it } from "vitest";

import { pseudoMessages } from "./pseudo-locale.js";

describe("the pseudo-locale", () => {
  it("accents the words and keeps values, plural forms and element tags", () => {
    expect(
      pseudoMessages({
        text: "Write a CV",
        parts: ["Read <0>the guide</0> for ", ["name"], ["when", "date", "short"]],
        plural: [["count", "plural", { offset: 1, one: ["#", " fact"], other: ["#", " facts"] }]],
      }),
    ).toEqual({
      text: "Ŵŕĩţē à ĆV",
      parts: ["Ŕēàď <0>ţĥē ĝũĩďē</0> ƒōŕ ", ["name"], ["when", "date", "short"]],
      plural: [["count", "plural", { offset: 1, one: ["#", " ƒàćţ"], other: ["#", " ƒàćţś"] }]],
    });
  });
});
