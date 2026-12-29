import { describe, expect, it } from "vitest";

import { type ListedFactInput, unlistedFactCheck } from "./accomplishment-ledger-unlisted-facts.js";

const isUnlistedFact = (fact: ListedFactInput, entries: readonly string[]) =>
  unlistedFactCheck(entries).isUnlisted(fact);

// Fictional facts only.
const review = {
  category: "project",
  field: "review screen",
  value:
    "Draft and comments side by side, triage of each comment with accept, reject, defer and override, version history with a changes-only view, and visible failure states with retry",
};

describe("facts the accomplishment list does not carry (#4023)", () => {
  it("finds a fact whose detail was reduced to a label", () => {
    expect(isUnlistedFact(review, ["Built a review screen with triage and version history"])).toBe(
      true,
    );
    expect(isUnlistedFact(review, [`Built the screen: ${review.value}`])).toBe(false);
  });

  it("reads each sentence of a fact on its own", () => {
    const first = "Moved the monthly billing pipeline to event sourcing.";
    const second = "Wrote replay tests over forty invented invoices before every release.";
    const fact = { category: "achievement", field: "achievement", value: `${first} ${second}` };
    expect(isUnlistedFact(fact, [first])).toBe(true);
    expect(isUnlistedFact(fact, [first, second])).toBe(false);
  });

  it("leaves out names, short labels and facts that state no work", () => {
    expect(isUnlistedFact({ category: "project", field: "name", value: "Parcel sorter" }, [])).toBe(
      false,
    );
    expect(isUnlistedFact({ ...review, category: "skill" }, [])).toBe(false);
  });
});
