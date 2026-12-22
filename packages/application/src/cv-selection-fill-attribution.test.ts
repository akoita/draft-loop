import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { rolesMissingFromDraft } from "./author-role-presence.js";
import { restoreMissingRoles } from "./author-role-restore.js";
import { fillMissingSelectionEntries, type SelectionFill } from "./cv-selection-fill.js";
import { buildRoleFrame } from "./role-frame.js";

// Fictional roles, projects and drafts only.
const provenance = [
  { sourceId: "source-1", versionId: "version-1", kind: "candidate-provided", quote: "A quote." },
];
const role = (subjectId: string, title: string, employer: string, dates: string) =>
  Object.entries({ role: title, employer, date: dates }).map(([category, value]) => ({
    id: `${subjectId}-${category}`,
    category,
    subjectId,
    value,
    provenance,
  }));
const frame = buildRoleFrame([
  ...role("lead", "Lead Engineer", "Example Ledger", "2020 to 2024"),
  ...role("eng", "Engineer", "Example Ledger", "2016 to 2020"),
  ...role("freight", "Developer", "Sample Freight SAS", "2013 to 2016"),
  ...role("bank", "Analyst", "Demo Bank", "2010 to 2013"),
] as never);

type Line = readonly [type: "paragraph" | "bullet", text: string];
const section = (kind: string, lines: readonly Line[]) => ({
  id: kind,
  kind,
  title: kind,
  blocks: lines.map(([type, text], index) => ({
    id: `${kind}-${index}`,
    type,
    text,
    claimIds: [],
  })),
});
const draft = (experience: readonly Line[], projects?: readonly Line[]) =>
  ({
    id: "artifact-1",
    language: "en",
    sections: [
      section("experience", experience),
      ...(projects === undefined ? [] : [section("projects", projects)]),
    ],
    claims: [],
  }) as unknown as DraftArtifact;

const fill = (id: string, value: string, rest: Partial<SelectionFill> = {}) =>
  ({
    id,
    action: { basis: "inferred", value, readsFrom: {} },
    evidence: [{ sourcePath: "career-profile/source/source-1", excerpt: `Source of ${id}.` }],
    ...rest,
  }) as unknown as SelectionFill;
const at = (subjectId: string) => {
  const { role: title, employer } =
    frame.roles.find((entry) => entry.subjectId === subjectId) ?? {};
  return { subjectId, role: title, employer };
};
const textsOf = (artifact: DraftArtifact, index = 0) =>
  artifact.sections[index]?.blocks.map(({ text }) => text);
const place = (lines: readonly Line[], ...fills: SelectionFill[]) =>
  fillMissingSelectionEntries(draft(lines), fills, frame.roles);

const lead: Line = ["paragraph", "Lead Engineer, Example Ledger | 2020 to 2024"];
const engineer: Line = ["paragraph", "Engineer, Example Ledger | 2016 to 2020"];
const freight: Line = ["paragraph", "Developer, Sample Freight | 2013 to 2016"];
const bank: Line = ["paragraph", "Analyst, Demo Bank | 2010 to 2013"];

describe("a line goes under its own job", () => {
  it("stops at the next header when roles in a row hold no bullet", () => {
    const { artifact } = place(
      [freight, bank, ["bullet", "Built reports."]],
      fill("route", "Planned the delivery routes", at("freight")),
    );
    expect(textsOf(artifact)).toEqual([
      freight[1],
      "Planned the delivery routes",
      bank[1],
      "Built reports.",
    ]);
  });

  it("stays under an employer whose title and dates stand on the next line", () => {
    const { artifact } = place(
      [["paragraph", "Sample Freight"], ["paragraph", "Developer | 2013 to 2016"], bank],
      fill("route", "Planned the delivery routes", at("freight")),
    );
    expect(textsOf(artifact)?.indexOf("Planned the delivery routes")).toBe(2);
  });

  it("tells two jobs at one employer apart by their years, whatever the title's language", () => {
    const { artifact } = place(
      [
        ["paragraph", "Responsable technique, Example Ledger | 2020 – 2024"],
        ["bullet", "Ran the platform."],
        ["paragraph", "Ingénieur, Example Ledger | 2016 – 2020"],
        ["bullet", "Wrote services."],
      ],
      fill("old", "Migrated the reporting warehouse", at("eng")),
      fill("new", "Hired seven engineers", {
        ...at("lead"),
        evidence: [{ sourcePath: "a", excerpt: "Hired 7: seven engineers." }] as never,
      }),
    );
    expect(textsOf(artifact)?.indexOf("Hired seven engineers")).toBe(2);
    expect(textsOf(artifact)?.at(-1)).toBe("Migrated the reporting warehouse");
  });

  it("never takes the other job at the same employer, or another job, as a place", () => {
    const { added, skipped } = place(
      [lead, ["bullet", "Shipped React and TypeScript screens."]],
      fill("old", "Rebuilt React and TypeScript forms", at("eng")),
      fill("gone", "Moved React and TypeScript builds", at("bank")),
    );
    expect(added).toEqual([]);
    expect([...(skipped ?? [])]).toEqual([
      ["old", "no-place"],
      ["gone", "no-place"],
    ]);
  });
});

describe("project work goes under its own project", () => {
  const project = {
    text: "Sample Atlas",
    evidence: [{ sourcePath: "career-profile/source/source-1", excerpt: "Sample Atlas" }],
  } as unknown as NonNullable<SelectionFill["project"]>;
  const maps = fill("maps", "Drew React and TypeScript maps", { subjectId: "atlas", project });

  it("does not join a job or another project that shares its tools", () => {
    const { artifact } = fillMissingSelectionEntries(
      draft(
        [lead, ["bullet", "Shipped React and TypeScript screens."]],
        [
          ["paragraph", "Sample Router"],
          ["bullet", "Wrote React and TypeScript panels."],
        ],
      ),
      [maps],
      frame.roles,
    );
    expect(textsOf(artifact)).toHaveLength(2);
    expect(textsOf(artifact, 1)).toEqual([
      "Sample Router",
      "Wrote React and TypeScript panels.",
      "Sample Atlas",
      "Drew React and TypeScript maps",
    ]);
    expect(new Set(artifact.claims.map(({ sectionId }) => sectionId))).toEqual(
      new Set(["projects"]),
    );
  });

  it("joins the line that names it", () => {
    const { artifact } = place(
      [lead, ["paragraph", "Sample Atlas, an open map"], ["bullet", "Published it."], bank],
      maps,
    );
    expect(textsOf(artifact)?.[3]).toBe("Drew React and TypeScript maps");
  });
});

describe("an added line says something new", () => {
  it("adds one of two wordings of the same work, and counts the other as stated", () => {
    const { added, stated } = place(
      [freight],
      fill("one", "Automated nightly release pipelines", at("freight")),
      fill("two", "Automated the nightly release pipelines with scripts", at("freight")),
      fill("bank", "Automated nightly release pipelines", at("freight")),
      fill("other", "Automated nightly backup restores", at("freight")),
    );
    expect(added.map(({ id }) => id)).toEqual(["one", "other"]);
    expect([...(stated ?? [])]).toEqual(["two", "bank"]);
  });

  it("keeps the same work done in two jobs, and different figures", () => {
    const figure = (id: string, share: string) =>
      fill(id, `Reduced monthly support costs by ${share}`, {
        ...at("freight"),
        evidence: [{ sourcePath: "a", excerpt: `Costs fell by ${share}.` }] as never,
      });
    const { added } = place(
      [freight, bank],
      fill("a", "Mentored several junior engineers", at("freight")),
      fill("b", "Mentored several junior engineers", at("bank")),
      figure("c", "20%"),
      figure("d", "35%"),
    );
    expect(added.map(({ id }) => id)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("a draft in another language than the profile", () => {
  const french = {
    ...draft([
      ["paragraph", "Développeur, Sample Freight | 2013 à 2016"],
      ["bullet", "Conception des tournées de livraison pour les équipes de la région."],
      ["bullet", "Mise en place des outils de suivi avec les clients et les transporteurs."],
    ]),
    language: "fr",
    claims: [
      {
        id: "c1",
        blockId: "experience-1",
        evidence: [{ excerpt: "I planned the delivery routes for the regional teams in 2014." }],
      },
    ],
  } as unknown as DraftArtifact;
  const cited = fill("routes", "Planned the delivery routes for the regional teams", {
    ...at("freight"),
    evidence: [
      { sourcePath: "a", excerpt: "planned the delivery routes for the regional teams" },
    ] as never,
  });
  const uncited = fill("audit", "Led the audit of the fleet with the finance team", at("freight"));

  it("counts a cited translation as stated and adds no line in the profile's language", () => {
    const result = fillMissingSelectionEntries(french, [cited, uncited], frame.roles);
    expect(result.artifact).toBe(french);
    expect([...(result.stated ?? [])]).toEqual(["routes"]);
    expect([...(result.skipped ?? [])]).toEqual([["audit", "other-language"]]);
  });
});

describe("roles at one employer", () => {
  const missing = (...lines: Line[]) =>
    rolesMissingFromDraft(frame, draft([...lines, freight, bank])).map(
      ({ subjectId }) => subjectId,
    );

  it("reports and restores the older job the draft leaves out", () => {
    expect(missing(lead)).toEqual(["eng"]);
    const { artifact } = restoreMissingRoles(draft([lead, freight, bank]), frame);
    expect(textsOf(artifact)).toEqual([lead[1], engineer[1], freight[1], bank[1]]);
  });

  it("accepts a line per job, one employer over dated lines, and jobs written as one", () => {
    expect(missing(lead, engineer)).toEqual([]);
    expect(
      missing(
        ["paragraph", "Example Ledger"],
        ["paragraph", "Lead Engineer | 2020 to 2024"],
        ["bullet", "Ran the platform."],
        ["paragraph", "Engineer | 2016 to 2020"],
      ),
    ).toEqual([]);
    expect(
      missing(["paragraph", "Engineer then Lead Engineer, Example Ledger | 2016 to 2024"]),
    ).toEqual([]);
  });
});
