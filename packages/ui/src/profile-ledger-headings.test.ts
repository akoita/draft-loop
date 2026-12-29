import { describe, expect, it } from "vitest";
import type { CanonicalCandidateProfileFactResult } from "./bridge.js";
import { ledgerRoleGroups } from "./profile-ledger-model.js";
import { provenance } from "./shared.test-support.js";

// Fictional people, employers and projects only.
let nextFact = 0;
const fact = (subjectId: string, category: string, value: string, field = category) => {
  nextFact += 1;
  return {
    id: `f${nextFact}`,
    subjectId,
    category,
    field,
    value,
    provenance: [provenance],
  } as CanonicalCandidateProfileFactResult;
};

/** The heading of each group when every subject holds one entry that cites all its facts. */
function headings(facts: readonly CanonicalCandidateProfileFactResult[]): readonly string[] {
  const entries = [...new Set(facts.map(({ subjectId }) => subjectId as string))].map(
    (subjectId) => ({
      id: `e-${subjectId}`,
      subjectId,
      roleFactIds: facts.filter((one) => one.subjectId === subjectId).map(({ id }) => id),
      action: { value: "Did the work" },
      part: { value: "contributed" as const },
      skills: [],
      strength: "activity-only" as const,
    }),
  );
  return ledgerRoleGroups(entries, facts).map(({ title }) => title);
}

describe("the headings of the accomplishment list", () => {
  it("names a job by its stated title, not by a sentence another document says about it", () => {
    expect(
      headings([
        fact("notes", "role", "Robin became lead"),
        fact("notes", "employer", "Acme"),
        fact("notes", "date", "January 2020 to May 2022"),
        fact("cv", "role", "Backend Engineer and Tech Lead"),
        fact("cv", "employer", "Acme"),
        fact("cv", "date", "Jan 2020 to May 2022"),
      ]),
    ).toEqual(["Backend Engineer and Tech Lead · Acme · Jan 2020 to May 2022"]);
    expect(
      headings([
        fact("s", "role", "The team was two people, the manager and them."),
        fact("s", "employer", "Acme"),
      ]),
    ).toEqual(["Acme"]);
  });

  it("names a project by its stated name, then its description, then its repository", () => {
    expect(
      headings([
        fact("a", "project", "Settles trades between two ledgers"),
        fact("a", "project", "Orbit", "name"),
        fact("b", "project", "https://github.com/someone/lantern: a reading lamp planner"),
        fact("c", "approved-link", "https://github.com/someone/compass/pull/12"),
        fact("c", "achievement", "Shipped the first release, with setup notes"),
        fact("d", "project", "It is the billing system of Acme, then of its group."),
      ]),
    ).toEqual(["Orbit", "a reading lamp planner", "compass", "Billing system of Acme"]);
  });

  it("never names work by a link or a contact detail, and lists training last", () => {
    expect(
      headings([
        fact("contact", "contact", "+00 1 23 45 67 89"),
        fact("contact", "approved-link", "https://www.example.com/in/robin"),
        fact("course", "certification", "Introduction to Kubernetes, 2025"),
        fact("degree", "education", "MSc in Computer Science"),
        fact("orbit", "project", "Orbit"),
        fact("language", "language", "French native speaker"),
      ]),
    ).toEqual(["Orbit", "Training and certificates", "Other"]);
  });
});
