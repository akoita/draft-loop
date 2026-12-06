import { describe, expect, it } from "vitest";

import { parseRoleDateRange, roleDateAfter } from "./role-dates.js";

describe("role date ranges", () => {
  it.each([
    ["2018 to 2023", { start: { year: 2018, month: 0 }, end: { year: 2023, month: 0 } }],
    ["Mar 2021 – present", { start: { year: 2021, month: 3 }, end: "ongoing" }],
    [
      "sept. 2019 – déc. 2021, Paris",
      { start: { year: 2019, month: 9 }, end: { year: 2021, month: 12 } },
    ],
  ])("reads %j", (text, expected) => {
    expect(parseRoleDateRange(text)).toEqual(expected);
  });

  it.each(["2020", "a few years", "2018 - soon"])("reads no range in %j", (text) => {
    expect(parseRoleDateRange(text)).toBeUndefined();
  });

  it("compares ends, with an ongoing one newest and an unknown month undecided", () => {
    expect(roleDateAfter("ongoing", { year: 2024, month: 1 })).toBe(true);
    expect(roleDateAfter({ year: 2020, month: 0 }, { year: 2020, month: 5 })).toBeUndefined();
    expect(roleDateAfter("ongoing", "ongoing")).toBeUndefined();
  });
});
