import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createLedgerCapabilities } from "./accomplishment-ledger-capabilities.js";
import {
  type LedgerEntryView,
  type LedgerScreenView,
  normalizeLedgerResult,
  validateLedgerCorrectInput,
  validateLedgerInput,
} from "./accomplishment-ledger-contract.js";
import type { CanonicalCandidateProfileFactResult, CapabilityPort } from "./bridge.js";
import {
  ledgerEntryCorrections,
  ledgerPendingReadDelayMs,
  ProfileLedgerView,
} from "./profile-ledger.js";
import {
  ledgerBuildMessage,
  ledgerPartWorthShowing,
  ledgerRoleGroups,
  plainLedgerText,
} from "./profile-ledger-model.js";

const provenance = {
  storeId: "store-1",
  knowledgeBaseId: "ckb-1",
  sourceId: "source-1",
  versionId: "version-1",
  kind: "candidate-provided" as const,
};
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
      onBuild={() => undefined}
      {...overrides}
    />,
  );
}

describe("the accomplishment ledger on the career profile", () => {
  it("groups entries by role, named from the profile facts", () => {
    const groups = ledgerRoleGroups(view.ledger?.entries ?? [], facts);
    expect(groups.map((group) => group.title)).toEqual(["Platform lead · Acme", "Role s-other"]);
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
    expect(html).not.toContain("List my accomplishments");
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

  it("offers a build when there is no list, and only for a reviewed profile", () => {
    expect(render({ view: null })).toContain("List my accomplishments");
    const unreviewed = render({ view: null, reviewed: false });
    expect(unreviewed).not.toContain("List my accomplishments");
    expect(unreviewed).toContain("Review this profile to list its accomplishments.");
  });

  it("offers to look for more on a current list, where the host can (#3710)", () => {
    const html = render({ view, onExtend: () => undefined });
    expect(html).toContain("Look for more accomplishments");
    expect(html).toContain("What is listed stays.");
    expect(render({ view })).not.toContain("Look for more accomplishments");
    const stale = render({ view: { ...view, stale: true }, onExtend: () => undefined });
    expect(stale).not.toContain("Look for more accomplishments");
  });

  it("offers an update when the list is stale", () => {
    const html = render({ view: { ...view, stale: true } });
    expect(html).toContain("Update the list");
    expect(html).toContain("reviewed again after this list was made");
  });

  it("says a build is running and disables the button", () => {
    const html = render({
      view: { stale: false, reviewedVersion: 3, build: { status: "pending" } },
    });
    expect(html).toContain("Listing your accomplishments.");
    expect(html).toContain("you can leave this page");
    expect(html).toContain('class="profile-generation-spinner"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>List my accomplishments/u);
  });

  it("names why a build stopped", () => {
    expect(
      ledgerBuildMessage({ stale: false, build: { status: "done", outcome: "paused" } }),
    ).toMatch(/paused/u);
    expect(ledgerBuildMessage({ stale: false, build: { status: "done", outcome: "built" } })).toBe(
      undefined,
    );
  });
});

describe("the ledger bridge contract", () => {
  it("accepts a screen view and an empty answer", () => {
    expect(normalizeLedgerResult({ workspaceId: "w", profileId: "p", view })?.view).toEqual(view);
    expect(normalizeLedgerResult({ workspaceId: "w", profileId: "p", view: null })?.view).toBe(
      null,
    );
  });

  it("refuses source details and malformed fields", () => {
    const leaked = structuredClone(view) as unknown as {
      ledger: { entries: Record<string, unknown>[] };
    };
    (leaked.ledger.entries[0] as Record<string, unknown>).action = {
      value: "x",
      quote: "y",
      source: provenance,
    };
    expect(normalizeLedgerResult({ workspaceId: "w", profileId: "p", view: leaked })).toBe(
      undefined,
    );
    expect(validateLedgerInput({ workspaceId: "w", profileId: "p", extra: 1 })).toBe(undefined);
  });

  it("offers capabilities only when the host has both commands", () => {
    const port = (commands: readonly string[]) =>
      ({
        hasCapability: (command: string) => commands.includes(command),
      }) as unknown as CapabilityPort;
    const unwrap = <Value,>(result: { ok: true; value: Value }) => result.value;
    expect(createLedgerCapabilities(port(["ledger.get"]), unwrap as never)).toBe(undefined);
    expect(
      createLedgerCapabilities(port(["ledger.get", "ledger.build"]), unwrap as never),
    ).toBeDefined();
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
    const result = { workspaceId: "w", profileId: "p", view: folded };
    expect(normalizeLedgerResult(result)?.view?.ledger?.entries[2]?.repeated).toBe(true);
  });

  it("validates a correction batch", () => {
    const input = {
      workspaceId: "w",
      profileId: "p",
      baseVersion: 2,
      corrections: [{ kind: "usage", entryId: "e1", usage: null }],
    };
    expect(validateLedgerCorrectInput(input)).toEqual(input);
    expect(validateLedgerCorrectInput({ ...input, corrections: [] })).toBe(undefined);
    expect(
      validateLedgerCorrectInput({
        ...input,
        corrections: [{ kind: "correct", entryId: "e1", field: "skills", value: "x" }],
      }),
    ).toBe(undefined);
  });
});

describe("reading a pending build again", () => {
  it("keeps reading for about 30 minutes, often at first", () => {
    expect(ledgerPendingReadDelayMs(0)).toBe(5_000);
    expect(ledgerPendingReadDelayMs(12)).toBe(15_000);
    let waited = 0;
    let reads = 0;
    for (let delay = ledgerPendingReadDelayMs(reads); delay !== undefined; reads += 1) {
      waited += delay;
      delay = ledgerPendingReadDelayMs(reads + 1);
    }
    expect(waited).toBeGreaterThanOrEqual(30 * 60_000);
    expect(waited).toBeLessThan(31 * 60_000);
  });
});
