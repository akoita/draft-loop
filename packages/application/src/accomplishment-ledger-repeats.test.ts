import { describe, expect, it } from "vitest";

import { ledgerPlaces } from "./accomplishment-ledger-places.js";
import { withoutRepeatedEntries } from "./accomplishment-ledger-repeats.js";

// Fictional accomplishments only.
const listed =
  "Moved the monthly billing pipeline to event sourcing with replay tests on 40 invoices";

const repeats = (action: string, outcome = "") => {
  const entry = (id: string, value: string, text: string) => ({
    id,
    subjectId: "s1",
    action: { value },
    strength: "activity-only" as const,
    text,
  });
  const entries = [entry("listed", listed, listed), entry("new", action, `${action} ${outcome}`)];
  return !withoutRepeatedEntries(entries, ({ text }) => text).some(({ id }) => id === "new");
};

describe("entries that say again what is listed (#4026)", () => {
  it("finds a rewording and keeps what adds words or a number", () => {
    expect(repeats("Moved monthly billing pipeline to event sourcing")).toBe(true);
    expect(repeats("Moved the monthly billing pipeline to event sourcing in 3 weeks")).toBe(false);
    expect(repeats("Trained four colleagues on the release checklist")).toBe(false);
    // Another piece of work with the same outcome is not a repeat, nor is one too short to tell.
    expect(repeats("Wrote onboarding notes", listed)).toBe(false);
    expect(repeats("Moved billing")).toBe(false);
  });

  it("keeps the fuller entry of a subject, unless the shorter one is better proved", () => {
    const entry = (
      id: string,
      text: string,
      strength: "measured-outcome" | "activity-only" = "activity-only",
      subjectId = "s1",
    ) => ({ id, action: { value: text }, strength, subjectId });
    const short = "Moved the billing pipeline to event sourcing";
    const ids = (entries: readonly ReturnType<typeof entry>[]) =>
      withoutRepeatedEntries(entries, ({ action }) => action.value).map(({ id }) => id);

    expect(ids([entry("short", short), entry("full", listed), entry("again", listed)])).toEqual([
      "full",
    ]);
    expect(ids([entry("short", short, "measured-outcome"), entry("full", listed)])).toEqual([
      "short",
      "full",
    ]);
    expect(ids([entry("short", short, "activity-only", "s2"), entry("full", listed)])).toEqual([
      "short",
      "full",
    ]);
  });

  it("compares the documents that tell one job, and folds copies outside any job", () => {
    const of = (subjectId: string, category: string, value: string) => ({
      subjectId,
      category,
      value,
    });
    const placeOf = ledgerPlaces([
      of("cv", "role", "Engineer"),
      of("cv", "date", "Jun 2022 to Jun 2024"),
      of("notes", "employer", "Acme"),
      of("notes", "date", "June 2022 to June 2024"),
      of("later", "employer", "Umbra"),
      of("later", "date", "Jul 2024 to present"),
      of("headline", "role", "Senior Engineer"),
      of("project", "project", "Billing"),
    ]);
    const entry = (subjectId: string, text: string) => ({
      id: subjectId,
      subjectId,
      action: { value: text },
      strength: "activity-only" as const,
    });
    const kept = (entries: readonly ReturnType<typeof entry>[]) =>
      withoutRepeatedEntries(entries, ({ action }) => action.value, placeOf).map(({ id }) => id);

    const short = "Moved the billing pipeline to event sourcing";
    // One job told by two documents; a rewording is enough.
    expect(kept([entry("notes", short), entry("cv", listed)])).toEqual(["cv"]);
    // The copy under a real job stays, whatever comes first.
    expect(
      kept([entry("headline", listed), entry("project", listed), entry("cv", listed)]),
    ).toEqual(["cv"]);
    // Two jobs may have done the same work, and a rewording elsewhere may be other work.
    expect(kept([entry("cv", listed), entry("later", listed)])).toEqual(["cv", "later"]);
    expect(kept([entry("cv", listed), entry("project", short)])).toEqual(["cv", "project"]);
  });
});
