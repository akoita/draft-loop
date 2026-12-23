import type { DraftArtifact } from "@draft-loop/schemas";
import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { describe, expect, it } from "vitest";

import {
  cvSelectionFillEnabled,
  fillMissingSelectionEntries,
  fillWithinPageTarget,
  type SelectionFill,
  selectionFillFindings,
  selectionFillPageFindings,
  selectionFills,
} from "./cv-selection-fill.js";

// Fictional accomplishments, roles and drafts only.
const source = {
  storeId: "store-1",
  knowledgeBaseId: "kb-1",
  sourceId: "source-1",
  versionId: "version-1",
  kind: "candidate-provided" as const,
};
const entry = (id: string, subjectId: string, value: string, excerpt?: string) =>
  ({
    id,
    subjectId,
    roleFactIds: [],
    action:
      excerpt === undefined
        ? { basis: "inferred", value, readsFrom: { entryIds: [], factIds: [] } }
        : { basis: "quoted", value, excerpt, source },
    part: { basis: "inferred", value: "owned", readsFrom: { entryIds: [], factIds: [] } },
    scale: null,
    outcome: null,
    consequence: null,
    skills: [],
    strength: "no-outcome",
  }) as unknown as AccomplishmentLedgerEntry;

const block = (id: string, type: "paragraph" | "bullet", text: string) => ({
  id,
  type,
  text,
  claimIds: [],
});
const draft = {
  id: "artifact-1",
  sections: [
    {
      id: "summary",
      kind: "summary",
      title: "Summary",
      blocks: [block("s1", "paragraph", "An engineer.")],
    },
    {
      id: "experience",
      kind: "experience",
      title: "Experience",
      blocks: [
        block("r1", "paragraph", "Staff Engineer | Example Ledger | 2022 to present"),
        block("r1intro", "paragraph", "Platform work for the settlement team."),
        block("r1b1", "bullet", "Designed the payment ledger service for settlements."),
        block("r2", "paragraph", "Engineer, Sample Freight SAS"),
        block("r2b1", "bullet", "Automated the nightly release pipelines."),
        block("loose", "paragraph", "Skills: Go, SQL."),
      ],
    },
  ],
  claims: [],
} as unknown as DraftArtifact;

const fill = (id: string, value: string, employer: string | undefined, cited = true) =>
  ({
    id,
    action: { basis: "inferred", value, readsFrom: {} },
    employer,
    evidence: cited ? [{ sourcePath: "career-profile/source/source-1", excerpt: "A quote." }] : [],
  }) as unknown as SelectionFill;

describe("selectionFills", () => {
  it("gives each chosen entry, must-include first, its role and the evidence its line cites", () => {
    const fills = selectionFills(
      {
        roles: [{ subjectId: "sub-1", role: "Engineer", employer: "Sample Freight SAS" }],
        items: [
          { entryId: "a", subjectId: "sub-1", tier: "must-include" },
          { entryId: "b", subjectId: "sub-1", tier: "should-include" },
          { entryId: "gone", subjectId: "sub-1", tier: "must-include" },
        ],
      } as never,
      [
        entry("a", "sub-1", "Mentored four junior engineers", "I mentored four juniors."),
        entry("b", "sub-1", "Wrote the on-call guide"),
      ],
    );
    expect(fills.map(({ id }) => id)).toEqual(["a", "b"]);
    expect(fills[0]).toMatchObject({ id: "a", employer: "Sample Freight SAS", role: "Engineer" });
    expect(fills[0]?.evidence).toEqual([
      {
        sourcePath: "career-profile/source/source-1",
        locator: "version:version-1",
        excerpt: "I mentored four juniors.",
      },
    ]);
  });
});

describe("fillMissingSelectionEntries (#3891)", () => {
  it("adds a missing entry after the last line of its role, with a cited unverified claim", () => {
    const { artifact, added } = fillMissingSelectionEntries(draft, [
      fill("e:1", "Mentored four junior engineers", "Sample Freight SAS"),
      fill("e2", "Migrated the reporting warehouse", "Example Ledger"),
    ]);
    expect(added.map(({ id }) => id)).toEqual(["e:1", "e2"]);
    expect(artifact.sections[1]?.blocks.map(({ id }) => id)).toEqual([
      "r1",
      "r1intro",
      "r1b1",
      "selection-added-e2",
      "r2",
      "r2b1",
      "selection-added-e-1",
      "loose",
    ]);
    expect(artifact.claims).toEqual([
      expect.objectContaining({
        id: "claim-selection-added-e2",
        blockId: "selection-added-e2",
        sectionId: "experience",
        substantive: true,
        status: "unverified",
        text: "Migrated the reporting warehouse",
      }),
      expect.objectContaining({ id: "claim-selection-added-e-1" }),
    ]);
    expect(artifact.claims[0]?.evidence).toHaveLength(1);
  });

  it("leaves a draft that carries the entry, an uncited entry and an absent role alone", () => {
    const result = fillMissingSelectionEntries(draft, [
      fill("carried", "Designed the payment ledger service", "Example Ledger"),
      fill("uncited", "Mentored four junior engineers", "Sample Freight", false),
      fill("no-role", "Negotiated vendor hosting contracts", "Unrelated Bakery"),
    ]);
    expect(result.added).toEqual([]);
    expect(result.artifact).toBe(draft);
  });

  it("places project work with no role by the names it shares, else first in Projects (#3905)", () => {
    const withProjects = {
      ...draft,
      sections: [
        ...draft.sections,
        {
          id: "projects",
          kind: "projects",
          title: "Projects",
          blocks: [
            block("p1", "paragraph", "Sample Router: an agent runtime on Example ADK 2.0"),
            block("p1b1", "bullet", "Wrote the budget guardrail."),
            block("p2", "paragraph", "Sample Atlas"),
            block("p2b1", "bullet", "Drew the maps."),
          ],
        },
      ],
    } as unknown as DraftArtifact;
    const { artifact, added } = fillMissingSelectionEntries(withProjects, [
      fill("named", "Built a Python layer on Example ADK with specialist agents", undefined),
      fill("plain", "Wrote the contributor handbook", undefined),
    ]);
    expect(added.map(({ id }) => id)).toEqual(["named", "plain"]);
    // A line of no named project never stands under another project's name.
    expect(artifact.sections[2]?.blocks.map(({ id }) => id)).toEqual([
      "selection-added-plain",
      "p1",
      "p1b1",
      "selection-added-named",
      "p2",
      "p2b1",
    ]);
  });

  it("writes a Projects section after Experience when the draft has none (#3946)", () => {
    const project = {
      text: "Sample Atlas",
      evidence: [{ sourcePath: "career-profile/source/source-1", excerpt: "Sample Atlas" }],
    };
    const { artifact, added, skipped } = fillMissingSelectionEntries(
      { ...draft, language: "en" } as DraftArtifact,
      [
        { ...fill("maps", "Drew the maps", undefined), subjectId: "atlas", project },
        { ...fill("tiles", "Cut the tiles", undefined), subjectId: "atlas", project },
        { ...fill("plain", "Wrote the contributor handbook", undefined), subjectId: "other" },
      ],
    );
    expect(added.map(({ id }) => id)).toEqual(["maps", "tiles", "plain"]);
    expect([...(skipped ?? [])]).toEqual([]);
    const projects = artifact.sections[2];
    expect(projects).toMatchObject({ id: "section-added-projects", title: "Projects", order: 2 });
    expect(projects?.blocks.map(({ id, type }) => `${type}:${id}`)).toEqual([
      "bullet:selection-added-plain",
      "paragraph:selection-added-project-atlas",
      "bullet:selection-added-maps",
      "bullet:selection-added-tiles",
    ]);
    expect(
      artifact.claims.find(({ blockId }) => blockId === "selection-added-project-atlas"),
    ).toMatchObject({ text: "Sample Atlas", evidence: project.evidence });
    expect(
      fillMissingSelectionEntries({ ...draft, language: "fr" } as DraftArtifact, [
        fill("plain", "Wrote the contributor handbook", undefined),
      ]).artifact.sections[2]?.title,
    ).toBe("Projets");
  });

  it("says why each missing entry was not added (#3915)", () => {
    const { added, skipped } = fillMissingSelectionEntries(draft, [
      fill("held", "Designed the payment ledger service", "Example Ledger"),
      fill("unsourced", "Ran the incident reviews", "Example Ledger", false),
      fill("figure", "Cut build time by 30%", "Example Ledger"),
      fill("homeless", "Wrote the contributor handbook", "Unrelated Bakery"),
      fill("placed", "Led the audit preparation", "Example Ledger"),
    ]);
    expect(added.map(({ id }) => id)).toEqual(["placed"]);
    expect([...(skipped ?? [])]).toEqual([
      ["unsourced", "no-source"],
      ["figure", "figure-not-shown"],
      ["homeless", "no-place"],
    ]);
  });

  it("stops adding should-include lines to a series of six bullets (#3983)", () => {
    const verbs = ["Led", "Wrote", "Ran", "Tuned", "Audited", "Mentored", "Migrated", "Chaired"];
    const fills = verbs.map((verb, index) => ({
      ...fill(`e${index}`, `${verb} the ${verb.toLowerCase()} programme`, "Example Ledger"),
      tier: index === 7 ? "must-include" : "should-include",
    })) as SelectionFill[];
    const { added, skipped } = fillMissingSelectionEntries(draft, fills);
    // The role holds one bullet: five should-include lines fit, and the must-include always does.
    expect(added.map(({ id }) => id)).toEqual(["e0", "e1", "e2", "e3", "e4", "e7"]);
    expect([...(skipped ?? [])]).toEqual([
      ["e5", "series-full"],
      ["e6", "series-full"],
    ]);
  });

  it("puts a further fact of the same role on a line the app wrote when the series is full (#4017)", () => {
    const verbs = ["Led", "Wrote", "Ran", "Tuned", "Audited", "Mentored", "Migrated"];
    const fills = verbs.map((verb, index) => ({
      ...fill(`e${index}`, `${verb} the ${verb.toLowerCase()} programme`, "Example Ledger"),
      subjectId: "role-1",
      tier: "should-include",
    })) as SelectionFill[];
    const { added, skipped, artifact } = fillMissingSelectionEntries(draft, fills);
    expect(added.map(({ id }) => id)).toEqual(["e0", "e1", "e2", "e3", "e4", "e5", "e6"]);
    expect([...(skipped ?? [])]).toEqual([]);
    const shared = artifact.sections
      .flatMap(({ blocks }) => blocks)
      .find(({ id }) => id === "selection-added-e0");
    expect(shared?.text).toBe(
      "Led the led programme. Mentored the mentored programme. Migrated the migrated programme.",
    );
    expect(shared?.claimIds).toEqual([
      "claim-selection-added-e0",
      "claim-selection-added-e5",
      "claim-selection-added-e6",
    ]);
    const claim = artifact.claims.find(({ id }) => id === "claim-selection-added-e5");
    expect(claim).toMatchObject({
      text: "Mentored the mentored programme",
      blockId: "selection-added-e0",
    });
  });

  it("keeps the limit in the Projects section the app writes (#3985)", () => {
    const project = {
      text: "Sample Atlas",
      evidence: [{ sourcePath: "career-profile/source/source-1", excerpt: "Sample Atlas" }],
    };
    const line = (id: string, subjectId: string, named: boolean, must = false) =>
      ({
        ...fill(id, `Shipped the ${id} part`, undefined),
        subjectId,
        tier: must ? "must-include" : "should-include",
        ...(named ? { project } : {}),
      }) as SelectionFill;
    const { added, skipped } = fillMissingSelectionEntries(
      { ...draft, language: "en" } as DraftArtifact,
      [
        ...["u1", "u2", "u3", "u4"].map((id) => line(id, "one", false)),
        ...["u5", "u6", "u7"].map((id) => line(id, "two", false)),
        line("must", "two", false, true),
        line("named", "atlas", true),
      ],
    );
    // Unnamed projects share one series; a named project starts its own.
    expect(added.map(({ id }) => id)).toEqual([
      "u1",
      "u2",
      "u3",
      "u4",
      "u5",
      "u6",
      "must",
      "named",
    ]);
    expect([...(skipped ?? [])]).toEqual([["u7", "series-full"]]);
  });

  it("leaves out a line whose figure its cited excerpts do not show (#3912)", () => {
    const figure = fill(
      "fig",
      "Halved support tickets, 40% fewer escalations",
      "Sample Freight SAS",
    );
    expect(fillMissingSelectionEntries(draft, [figure]).added).toEqual([]);
    const shown = {
      ...figure,
      evidence: [
        { sourcePath: "career-profile/source/source-1", excerpt: "Escalations fell by 40%." },
      ],
    } as SelectionFill;
    expect(fillMissingSelectionEntries(draft, [shown]).added.map(({ id }) => id)).toEqual(["fig"]);
  });

  it("adds an entry once when run again on its own result", () => {
    const fills = [fill("e2", "Migrated the reporting warehouse", "Example Ledger")];
    const once = fillMissingSelectionEntries(draft, fills);
    expect(fillMissingSelectionEntries(once.artifact, fills).added).toEqual([]);
  });
});

describe("fillWithinPageTarget (#4004)", () => {
  const verbs = ["Led", "Wrote", "Ran", "Tuned", "Audited"];
  const fills = verbs.map((verb, index) => ({
    ...fill(`e${index}`, `${verb} the ${verb.toLowerCase()} programme`, "Example Ledger"),
    tier: index === 0 ? "must-include" : "should-include",
  })) as SelectionFill[];
  const add = (chosen: readonly SelectionFill[]) => fillMissingSelectionEntries(draft, chosen);
  const blocks = (artifact: DraftArtifact) => artifact.sections[1]?.blocks.length ?? 0;

  it.each([
    [20, 5],
    [9, 3],
    [6, 1],
  ])("adds what fits in %i lines, the selection's first lines first", (room, count) => {
    const { added, skipped } = fillWithinPageTarget(
      fills,
      add,
      (artifact) => blocks(artifact) <= room,
    );
    expect(added.map(({ id }) => id)).toEqual(["e0", "e1", "e2", "e3", "e4"].slice(0, count));
    expect([...(skipped ?? [])].map(([, reason]) => reason)).toEqual(
      Array.from({ length: 5 - count }, () => "page-target"),
    );
    expect(selectionFillPageFindings(fills, skipped)).toHaveLength(count === 5 ? 0 : 1);
  });
});

describe("selectionFillFindings", () => {
  it("tells the person which lines were added, as one warning", () => {
    expect(selectionFillFindings([])).toEqual([]);
    const [finding] = selectionFillFindings([
      fill("e2", "Migrated the reporting warehouse", "Example Ledger"),
    ]);
    expect(finding).toMatchObject({ code: "selection-entry-added", severity: "warning" });
    expect(finding?.message).toContain('"Migrated the reporting warehouse"');
  });
});

describe("cvSelectionFillEnabled", () => {
  it("is on only when the setting says on", () => {
    expect(cvSelectionFillEnabled({})).toBe(false);
    expect(cvSelectionFillEnabled({ DRAFT_LOOP_CV_SELECTION_FILL: " On " })).toBe(true);
  });
});
