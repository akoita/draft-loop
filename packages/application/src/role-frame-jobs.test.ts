import { describe, expect, it } from "vitest";

import { missingRoleFindings, rolesMissingFromDraft } from "./author-role-presence.js";
import { restoreMissingRoles } from "./author-role-restore.js";
import { authorCvSelection } from "./cv-selection-author-input.js";
import { buildRoleFrame } from "./role-frame.js";

// Fictional employers and dates only.
const fact = (id: string, subjectId: string, category: string, value: string) => ({
  id,
  subjectId,
  category: category as never,
  value,
  provenance: [{ sourceId: "s1", versionId: "v1", kind: "candidate-provided", quote: value }],
});

const job = (subjectId: string, role: string | undefined, employer: string, dates: string) => [
  ...(role === undefined ? [] : [fact(`${subjectId}-r`, subjectId, "role", role)]),
  fact(`${subjectId}-e`, subjectId, "employer", employer),
  fact(`${subjectId}-d`, subjectId, "date", dates),
];

const severalDocuments = [
  ...job("notes", undefined, "Northwind", "June 2022 to June 2024"),
  ...job("cv", "Senior Backend Engineer", "Northwind", "Jun 2022 to Jun 2024"),
  ...job("letter", undefined, "Northwind", "2022 to 2024"),
  ...job("old-notes", "without the title, I acted as a lead.", "Globex", "2015 to 2018"),
  ...job("old-client", undefined, "Initech", "2015 to 2018"),
  ...job("old-cv", "Software Engineer", "Globex, assignment at Initech", "May 2015 to May 2018"),
];

const draft = (texts: readonly string[]) => ({
  id: "draft",
  version: 1,
  claims: [],
  sections: [
    {
      id: "experience",
      kind: "experience",
      title: "Experience",
      blocks: texts.map((text, index) => ({
        id: `b${index}`,
        type: text.startsWith("Built") ? "bullet" : "paragraph",
        text,
        claimIds: [],
      })),
    },
  ],
});

describe("a job that several documents state", () => {
  it("takes the title, employer and dates of its fullest statement", () => {
    const { roles } = buildRoleFrame(severalDocuments);

    expect(roles.filter(({ restates }) => restates === undefined)).toHaveLength(2);
    expect(roles.filter(({ role }) => role === "Senior Backend Engineer")).toHaveLength(3);
    expect(roles.find(({ subjectId }) => subjectId === "old-client")).toMatchObject({
      role: "Software Engineer",
      employer: "Globex, assignment at Initech",
      dates: "May 2015 to May 2018",
      restates: "old-cv",
    });
  });

  it("is not reported missing when the draft holds its line once", () => {
    const held = draft([
      "Northwind | Senior Backend Engineer | Jun 2022 to Jun 2024",
      "Built a fictional ledger.",
      "Globex, assignment at Initech | Software Engineer | May 2015 to May 2018",
      "Built a fictional pricer.",
    ]);
    expect(rolesMissingFromDraft(buildRoleFrame(severalDocuments), held)).toEqual([]);
  });

  it("is restored as one line when the draft leaves it out", () => {
    const empty = draft(["Built a fictional ledger."]);
    const frame = buildRoleFrame(severalDocuments);

    expect(missingRoleFindings(frame, empty)).toHaveLength(2);
    const { artifact } = restoreMissingRoles(empty as never, frame);
    expect(artifact.sections[0]?.blocks.map(({ text }) => text)).toEqual([
      "Built a fictional ledger.",
      "Senior Backend Engineer, Northwind | Jun 2022 to Jun 2024",
      "Software Engineer, Globex, assignment at Initech | May 2015 to May 2018",
    ]);
  });

  it("reads the employer's name and no title from the sentences filed beside them", () => {
    const { roles } = buildRoleFrame([
      fact("n-about", "notes", "employer", "Northwind was an online bookshop"),
      ...job("notes", undefined, "Northwind", "June 2022 to June 2024"),
      ...job("letter", undefined, "Northwind", "June 2022 to June 2024"),
      ...job("cv", "Senior Backend Engineer", "Northwind", "Jun 2022 to Jun 2024"),
      ...job("lead-note", "Ada became lead", "Globex Research", "January 2020 to May 2022"),
      ...job("lead-cv", "Engineer and Tech Lead", "Globex Research", "Jan 2020 to May 2022"),
    ]);

    expect(roles.filter(({ restates }) => restates === undefined)).toMatchObject([
      { subjectId: "cv", role: "Senior Backend Engineer", employer: "Northwind" },
      { subjectId: "lead-cv", role: "Engineer and Tech Lead", employer: "Globex Research" },
    ]);
  });

  it("keeps two titles, other years and an ambiguous statement apart", () => {
    const { roles } = buildRoleFrame([
      ...job("a", "Data Engineer", "Northwind", "2018 to 2020"),
      ...job("b", "Product Manager", "Northwind", "2018 to 2020"),
      ...job("c", undefined, "Northwind", "2018 to 2020"),
      ...job("d", "Data Engineer", "Northwind", "2020 to 2022"),
      ...job("e", "Data Engineer", "Northwind", "Mar 2020 to May 2022"),
      ...job("f", "Data Engineer", "Northwind", "Jun 2020 to May 2022"),
    ]);
    expect(roles.filter(({ restates }) => restates !== undefined)).toEqual([]);
  });

  it("lists its chosen entries under one role for the writer", () => {
    const roles = buildRoleFrame(severalDocuments).roles.map(
      ({ subjectId, role, employer, dates }) => ({
        subjectId,
        ...(role === undefined ? {} : { role }),
        ...(employer === undefined ? {} : { employer }),
        ...(dates === undefined ? {} : { dates }),
        undated: false,
      }),
    );
    const item = (entryId: string, subjectId: string) => ({
      entryId,
      subjectId,
      tier: "should-include" as const,
      answers: [],
      reason: "chosen",
    });
    const entry = (id: string) => ({
      id,
      action: { basis: "quoted", value: `Built ${id}` },
      scale: null,
      outcome: null,
      consequence: null,
      skills: [],
    });
    const selection = { roles, items: [item("one", "notes"), item("two", "cv")] };

    const view = authorCvSelection(selection, [entry("one"), entry("two")] as never);

    expect(view?.roles.map(({ role, entries }) => [role, entries.map(({ id }) => id)])).toEqual([
      ["Senior Backend Engineer, Northwind", ["one", "two"]],
    ]);
  });
});
