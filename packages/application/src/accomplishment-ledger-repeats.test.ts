import { describe, expect, it } from "vitest";

import { repeatsListedEntry, withoutRepeatedEntries } from "./accomplishment-ledger-repeats.js";

// Fictional accomplishments only.
const listed =
  "Moved the monthly billing pipeline to event sourcing with replay tests on 40 invoices";

const repeats = (action: string, outcome = "") =>
  repeatsListedEntry({ action, text: `${action} ${outcome}` }, [listed]);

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
});
