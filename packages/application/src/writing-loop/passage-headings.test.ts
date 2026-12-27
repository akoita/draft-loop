import { describe, expect, it } from "vitest";

import { headingsAbove } from "./passage-headings.js";

// An invented career.
const chunk = (id: string, text: string, ordinal: number, sourceId = "cv") => ({
  id,
  text,
  ordinal,
  sourceId,
});

describe("headings above a passage", () => {
  it("names the open headings of each passage, and closes one at the next of its level", () => {
    const above = headingsAbove([
      chunk("name", "# Ada Marsh", 0),
      chunk("jobs", "## Employment", 1),
      chunk("first", "<!-- note -->\n### Northwind — Lead — 2021", 2),
      chunk("work", "Led the migration.", 3),
      chunk("second", "### Contoso — Analyst — 2019", 4),
      chunk("more", "Wrote reports.", 5),
      chunk("study", "## Education", 6),
    ]);
    expect(above.get("work")).toEqual(["name", "jobs", "first"]);
    expect(above.get("second")).toEqual(["name", "jobs"]);
    expect(above.get("more")).toEqual(["name", "jobs", "second"]);
    expect(above.get("study")).toEqual(["name"]);
  });

  it("claims no heading past a missing passage or in another source", () => {
    const above = headingsAbove([
      chunk("first", "### Northwind", 0),
      chunk("later", "Wrote reports.", 2),
      chunk("other", "Taught a class.", 1, "notes"),
    ]);
    expect(above.get("later")).toEqual([]);
    expect(above.get("other")).toEqual([]);
  });
});
