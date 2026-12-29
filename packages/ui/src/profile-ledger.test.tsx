import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LedgerEntryView, LedgerScreenView } from "./accomplishment-ledger-contract.js";
import type { CanonicalCandidateProfileFactResult } from "./bridge.js";
import { ledgerEntryCorrections, ProfileLedgerView } from "./profile-ledger.js";
import {
  ledgerPartWorthShowing,
  ledgerRoleGroups,
  plainLedgerText,
} from "./profile-ledger-model.js";
import { provenance } from "./shared.test-support.js";

const facts: CanonicalCandidateProfileFactResult[] = [
  {
    id: "f-title",
    category: "role",
    field: "title",
    value: "Platform lead",
    provenance: [provenance],
  },
  {
    id: "f-employer",
    category: "role",
    field: "employer",
    value: "Acme",
    provenance: [provenance],
  },
];

const view: LedgerScreenView = {
  ledger: {
    version: 1,
    profileVersion: 3,
    createdAt: "2026-12-06T10:00:00.000Z",
    entries: [
      {
        id: "e1",
        subjectId: "s-acme",
        roleFactIds: ["f-title", "f-employer"],
        action: { value: "Moved billing to event sourcing", quote: "rebuilt billing on events" },
        part: { value: "led", quote: "I led the rebuild" },
        outcome: { value: "Invoices out in minutes, not days" },
        skills: [{ value: "Event sourcing", quote: "event sourcing" }],
        strength: "stated-outcome",
      },
      {
        id: "e2",
        subjectId: "s-other",
        roleFactIds: ["f-missing"],
        action: { value: "Ran the on-call rota", quote: "ran on-call" },
        part: { value: "owned", quote: "ran on-call" },
        skills: [],
        strength: "activity-only",
      },
    ],
    patterns: [
      { id: "p1", kind: "through-line", text: "Owns reliability", entryIds: ["e1", "e2"] },
    ],
  },
  stale: false,
  reviewedVersion: 3,
};

function render(overrides: Partial<Parameters<typeof ProfileLedgerView>[0]> = {}): string {
  return renderToStaticMarkup(
    <ProfileLedgerView
      view={view}
      facts={facts}
      reviewed={true}
      busy={false}
      problem={undefined}
      {...overrides}
    />,
  );
}

describe("the accomplishment ledger on the career profile", () => {
  it("groups entries by role, named from the profile facts", () => {
    const groups = ledgerRoleGroups(view.ledger?.entries ?? [], facts);
    expect(groups.map((group) => group.title)).toEqual(["Platform lead · Acme", "Other"]);
  });

  it("merges one job told several ways, runs newest first and names projects briefly", () => {
    const fact = (id: string, subjectId: string, category: string, value: string) =>
      ({
        id,
        subjectId,
        category,
        field: category,
        value,
        provenance: [provenance],
      }) as CanonicalCandidateProfileFactResult;
    const subjectFacts = [
      fact("a1", "s-agency", "employer", "Agency"),
      fact("a2", "s-agency", "date", "2010 to 2013"),
      fact("b1", "s-bank", "role", "Engineer"),
      fact("b2", "s-bank", "employer", "Bank"),
      fact("b3", "s-bank", "date", "Oct 2010"),
      fact("b4", "s-bank", "date", "May 2013"),
      fact("b5", "s-bank", "date", "He stayed on the payroll until 2020."),
      fact("b6", "s-bank", "role", "he became lead"),
      fact("c1", "s-later", "role", "Lead"),
      fact("c2", "s-later", "date", "Jun 2024 to present"),
      fact("d1", "s-project", "project", "**Orbit**, a settlement protocol. Solidity, Foundry."),
    ];
    const entry = (id: string, subjectId: string) => ({
      id,
      subjectId,
      roleFactIds: ["x"],
      action: { value: id },
      part: { value: "contributed" as const },
      skills: [],
      strength: "activity-only" as const,
    });
    const groups = ledgerRoleGroups(
      [
        entry("e1", "s-agency"),
        entry("e2", "s-project"),
        entry("e3", "s-bank"),
        entry("e4", "s-later"),
      ],
      subjectFacts,
    );
    expect(groups.map((group) => [group.title, group.entries.map(({ id }) => id)])).toEqual([
      ["Lead · Jun 2024 to present", ["e4"]],
      ["Engineer · Bank · Oct 2010 to May 2013", ["e1", "e3"]],
      ["Orbit", ["e2"]],
    ]);
  });

  it("hides an inferred contributed part and drops emphasis marks", () => {
    expect(ledgerPartWorthShowing({ value: "contributed" })).toBe(false);
    expect(ledgerPartWorthShowing({ value: "contributed", quote: "I helped" })).toBe(true);
    expect(ledgerPartWorthShowing({ value: "led" })).toBe(true);
    expect(plainLedgerText("Built **Resonate**  alone")).toBe("Built Resonate alone");
  });

  it("shows quotes for quoted values and labels inferred ones", () => {
    const html = render();
    expect(html).toContain("Platform lead · Acme");
    expect(html).toContain("rebuilt billing on events");
    expect(html).toContain("Led it");
    expect(html).toMatch(
      /Invoices out in minutes, not days <span class="profile-ledger-tag">Inferred/u,
    );
    expect(html).toContain("Owns reliability");
  });

  it("offers a search on a long list only (#3837)", () => {
    expect(render()).not.toContain("Search your accomplishments");
    const first = view.ledger?.entries[0];
    if (view.ledger === undefined || first === undefined) throw new Error("fixture");
    const long: LedgerScreenView = {
      ...view,
      ledger: {
        ...view.ledger,
        entries: Array.from({ length: 8 }, (_, index) => ({ ...first, id: `l${index}` })),
      },
    };
    expect(render({ view: long })).toContain("Search your accomplishments");
  });

  it("folds a long list to its section, its roles and one line for each accomplishment", () => {
    const first = view.ledger?.entries[0];
    if (view.ledger === undefined || first === undefined) throw new Error("fixture");
    const ofSize = (length: number): LedgerScreenView => ({
      ...view,
      ledger: {
        ...(view.ledger as NonNullable<LedgerScreenView["ledger"]>),
        entries: Array.from({ length }, (_, index) => ({ ...first, id: `l${index}` })),
      },
    });
    const long = render({ view: ofSize(8), onCorrect: () => undefined });
    expect(long).toMatch(
      /<details id="profile-accomplishments"[^>]*open=""><summary><h3[^>]*>Accomplishments<\/h3><span class="plain-profile-count">8</u,
    );
    expect(long).toContain(
      '<details class="fact-group profile-ledger-role"><summary><h4>Platform lead · Acme</h4><span class="plain-profile-count">8</span>',
    );
    expect(long.match(/<details><summary class="profile-ledger-action">/gu)).toHaveLength(8);
    // The line alone shows while folded; the quote and the buttons come after it.
    const line = /<summary class="profile-ledger-action">.*?<\/summary>/u.exec(long)?.[0] ?? "";
    expect(line).toContain("Moved billing to event sourcing");
    expect(line).not.toContain("rebuilt billing on events");
    expect(line).not.toContain("<button");

    const short = render({ view: ofSize(2) });
    expect(short).toContain('<details class="fact-group profile-ledger-role" open="">');
    expect(short).toContain('<details open=""><summary class="profile-ledger-action">');
  });

  it("asks about the same work listed with two parts, where corrections can be saved", () => {
    const first = view.ledger?.entries[0];
    if (view.ledger === undefined || first === undefined) throw new Error("fixture");
    const doubtful: LedgerScreenView = {
      ...view,
      ledger: {
        ...view.ledger,
        entries: [
          first,
          {
            ...first,
            id: "e1b",
            action: { value: "Helped move billing onto event sourcing" },
            part: { value: "contributed" },
          },
        ],
      },
    };
    expect(render({ view: doubtful })).not.toContain("point to settle");
    const html = render({ view: doubtful, onCorrect: () => undefined });
    expect(html).toContain("1 point to settle");
    expect(html).toContain("Confirm my part");
    expect(html).toContain("Suggested for all of them: Led it.");
    expect(html).toContain("Your evidence says so in its own words.");
    expect(html).toContain("Accept: Led it");
    expect(html).toContain("These are different things");
    expect(html).toContain('profile-ledger-question-role">Platform lead · Acme');
    expect(html).not.toContain("suggestions</button>");
    expect(render({ onCorrect: () => undefined })).not.toContain("point to settle");
  });

  it("says when there is nothing to list, and asks for a review first", () => {
    expect(render({ view: null })).toContain("Your evidence names no accomplishments yet.");
    const unreviewed = render({ view: null, reviewed: false });
    expect(unreviewed).toContain("Review this profile to list its accomplishments.");
  });

  it("offers no build and no model call: the list follows the reviewed facts", () => {
    const html = render({ view: { ...view, stale: true } });
    expect(html).not.toMatch(/List my accomplishments|Update the list|Look for more|model call/u);
    // An entry with nothing measured says nothing about it.
    expect(html).not.toContain("No stated outcome");
  });
});

describe("correcting the ledger on the career profile", () => {
  const entry = view.ledger?.entries[0] as LedgerEntryView;
  const values = {
    action: entry.action.value,
    scale: "",
    outcome: entry.outcome?.value ?? "",
    consequence: "",
  };

  it("sends only what the form changed", () => {
    expect(ledgerEntryCorrections(entry, values, "led", "")).toEqual([]);
    expect(
      ledgerEntryCorrections(
        entry,
        { ...values, outcome: "  Same-day invoices " },
        "owned",
        "interview-only",
      ),
    ).toEqual([
      { kind: "correct", entryId: "e1", field: "outcome", value: "Same-day invoices" },
      { kind: "part", entryId: "e1", part: "owned" },
      { kind: "usage", entryId: "e1", usage: "interview-only" },
    ]);
  });

  it("shows correction controls only where the host saves them, and labels the candidate's words", () => {
    expect(render()).not.toContain("Mark as wrong");
    const corrected: LedgerScreenView = {
      ...view,
      ledger: {
        ...(view.ledger as NonNullable<LedgerScreenView["ledger"]>),
        entries: [
          {
            ...entry,
            outcome: { value: "Same-day invoices", stated: true },
            review: { wrong: true, usage: "interview-only" },
          },
        ],
      },
    };
    const html = render({ view: corrected, onCorrect: () => undefined });
    expect(html).toContain("Not wrong after all");
    expect(html).toContain("Correct this accomplishment");
    expect(html).toMatch(/Same-day invoices <span class="profile-ledger-tag">Your words/u);
    expect(html).toContain("Marked wrong: never used");
    expect(html).toContain("Interview only");
  });
});

describe("repeated wordings", () => {
  it("shows each accomplishment once and says how many wordings it folds (#4058)", () => {
    const [first] = view.ledger?.entries ?? [];
    if (view.ledger === undefined || first === undefined) throw new Error("no entries");
    const reworded: LedgerEntryView = {
      ...first,
      id: "e3",
      action: { value: "Rebuilt invoicing as events" },
      repeated: true,
    };
    const folded = {
      ...view,
      ledger: { ...view.ledger, entries: [...view.ledger.entries, reworded] },
    };
    const html = render({ view: folded });
    expect(html).not.toContain("Rebuilt invoicing as events");
    expect(html).toContain("Show repeated wordings");
    expect(html).toContain("1 entry says the same");
    expect(render()).not.toContain("Show repeated wordings");
  });
});
