import { describe, expect, it } from "vitest";

import { buildRoleFrame } from "./role-frame.js";

// Fictional employers and dates only.
const fact = (id: string, subjectId: string, category: string, value: string) => ({
  id,
  subjectId,
  category: category as never,
  value,
});

describe("the role frame", () => {
  it("lists every employment newest first, undated ones last in profile order", () => {
    const frame = buildRoleFrame([
      fact("r1", "old", "role", "Analyst"),
      fact("e1", "old", "employer", "Northwind"),
      fact("d1", "old", "date", "2012 to 2015"),
      fact("r2", "now", "role", "Lead engineer"),
      fact("d2", "now", "date", "Mar 2021 – present"),
      fact("e3", "mystery", "employer", "Globex"),
      fact("r4", "mid", "role", "Engineer"),
      fact("d4", "mid", "date", "janv. 2016 - déc. 2020"),
      fact("a1", "mid", "achievement", "Shipped a fictional thing"),
      fact("s1", "skills", "skill", "TypeScript"),
    ]);

    expect(frame.roles.map((role) => role.subjectId)).toEqual(["now", "mid", "old", "mystery"]);
    expect(frame.undatedSubjectIds).toEqual(["mystery"]);
    expect(frame.roles[1]).toMatchObject({
      role: "Engineer",
      dates: "janv. 2016 - déc. 2020",
      range: { start: { year: 2016, month: 1 }, end: { year: 2020, month: 12 } },
      factIds: ["r4", "d4"],
    });
    expect(frame.roles[0]?.range?.end).toBe("ongoing");
  });

  it("orders by start date when two roles end the same year", () => {
    const frame = buildRoleFrame([
      fact("r1", "a", "role", "Contractor"),
      fact("d1", "a", "date", "2018 - 2020"),
      fact("r2", "b", "role", "Engineer"),
      fact("d2", "b", "date", "2019 - 2020"),
    ]);
    expect(frame.roles.map((role) => role.subjectId)).toEqual(["b", "a"]);
  });

  it("keeps an unreadable date undated rather than guessing", () => {
    const frame = buildRoleFrame([
      fact("r1", "a", "role", "Engineer"),
      fact("d1", "a", "date", "a few years"),
    ]);
    expect(frame.undatedSubjectIds).toEqual(["a"]);
    expect(frame.roles[0]?.range).toBeUndefined();
  });
});
