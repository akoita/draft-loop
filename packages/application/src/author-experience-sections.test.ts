import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { withOneExperienceSection, withoutRepeatedHeadings } from "./author-experience-sections.js";
import { rolesMissingFromDraft } from "./author-role-presence.js";
import type { RoleFrame } from "./role-frame.js";

// Fictional employers and dates only.
const section = (id: string, kind: string, title: string, texts: readonly string[]) => ({
  id,
  kind,
  title,
  blocks: texts.map((text, index) => ({
    id: `${id}-b${index}`,
    type: text.startsWith("Built") ? "bullet" : "paragraph",
    text,
    claimIds: [`${id}-c${index}`],
  })),
});

const draftOf = (sections: readonly ReturnType<typeof section>[]) =>
  ({
    sections,
    claims: sections.flatMap(({ id, blocks }) =>
      blocks.map((block) => ({ id: block.claimIds[0], sectionId: id, blockId: block.id })),
    ),
  }) as unknown as DraftArtifact;

const titles = (draft: DraftArtifact) => draft.sections.map(({ title }) => title);

describe("one Experience section", () => {
  it("takes in the jobs the writer gave a section of their own", () => {
    const draft = withOneExperienceSection(
      draftOf([
        section("s1", "experience", "Experience", [
          "Northwind | Lead engineer | Jun 2022 to present",
          "Built a fictional ledger.",
        ]),
        section("s2", "experience", "Globex, Backend Engineer", [
          "Globex | Backend Engineer | 2018 to 2022, Paris",
          "Built a fictional pricer.",
        ]),
        section("s3", "experience", "Initech, Analyst", ["Initech | Analyst | 2015 to 2018"]),
        section("s4", "projects", "Projects", ["Built a fictional game."]),
      ]),
    );

    expect(titles(draft)).toEqual(["Experience", "Projects"]);
    expect(draft.sections[0]?.blocks).toHaveLength(5);
    const held = new Map(draft.sections.map(({ id, blocks }) => [id, blocks.map((b) => b.id)]));
    for (const { sectionId, blockId } of draft.claims) {
      expect(held.get(sectionId as never)).toContain(blockId);
    }
  });

  it("keeps a section whose title says more than its first line", () => {
    const draft = draftOf([
      section("s1", "experience", "Experience", ["Northwind | Engineer | 2020 to 2022"]),
      section("s2", "experience", "Earlier experience", ["Globex | Engineer | 2016 to 2020"]),
      section("s3", "experience", "Initech, Analyst", ["Worked at Initech as an analyst"]),
    ]);
    expect(withOneExperienceSection(draft)).toBe(draft);
  });

  it("moves an employer that only the title names into the role line (#4114)", () => {
    const roles = [
      {
        subjectId: "job-globex",
        role: "Backend Engineer",
        employer: "Globex Research",
        dates: "2018 to 2022",
        range: { start: { year: 2018 }, end: { year: 2022 } },
        sources: [{ sourceId: "cv", versionId: "v1", excerpt: "Globex Research, 2018 to 2022" }],
      },
      { subjectId: "job-initech", role: "Analyst", employer: "Initech", dates: "2015 to 2018" },
    ] as unknown as RoleFrame["roles"];
    const written = draftOf([
      section("s1", "experience", "Experience", ["Northwind | Lead engineer | 2022 to present"]),
      section("s2", "experience", "Globex Research", [
        "Backend Engineer | 2018 to 2022, Paris",
        "Built a fictional pricer.",
      ]),
      // Its job has no source to cite for the name, so the section stays as written.
      section("s3", "experience", "Initech", ["Analyst | 2015 to 2018"]),
      section("s4", "experience", "Earlier work at Globex Research", ["Intern | 2016 to 2017"]),
    ]);
    const draft = withOneExperienceSection(written, roles);

    expect(titles(draft)).toEqual(["Experience", "Initech", "Earlier work at Globex Research"]);
    expect(draft.sections[0]?.blocks.map(({ text }) => text)).toEqual([
      "Northwind | Lead engineer | 2022 to present",
      "Globex Research | Backend Engineer | 2018 to 2022, Paris",
      "Built a fictional pricer.",
    ]);
    const header = draft.sections[0]?.blocks[1];
    expect(header?.claimIds).toEqual(["claim-employer-s2-b0", "s2-c0"]);
    expect(draft.claims.find(({ id }) => id === "claim-employer-s2-b0")).toMatchObject({
      text: "Globex Research",
      sectionId: "s1",
      blockId: "s2-b0",
      evidence: [{ sourcePath: "career-profile/source/cv", locator: "version:v1" }],
    });
    expect(
      rolesMissingFromDraft({ roles: roles.slice(0, 1) } as unknown as RoleFrame, draft),
    ).toEqual([]);
    // Without the profile's jobs, nothing says that the title is an employer.
    expect(withOneExperienceSection(written)).toBe(written);
  });

  it("joins a section that repeats the heading just before it (#4091)", () => {
    const draft = withoutRepeatedHeadings(
      draftOf([
        section("s1", "experience", "Experience", ["Northwind | Engineer | 2020 to 2022"]),
        section("s2", "experience", "experience ", [
          "Globex | Engineer | 2016 to 2020",
          "Built it.",
        ]),
        section("s3", "projects", "Projects", ["Built a fictional game."]),
        section("s4", "projects", "Projects", ["Built a fictional map."]),
        section("s5", "projects", "Open source", ["Built a fictional tool."]),
      ]),
    );
    expect(titles(draft)).toEqual(["Experience", "Projects", "Open source"]);
    expect(draft.sections.map(({ blocks }) => blocks.length)).toEqual([3, 2, 1]);
    expect(draft.claims.map(({ sectionId }) => sectionId)).toEqual([
      "s1",
      "s1",
      "s1",
      "s3",
      "s3",
      "s5",
    ]);
    expect(withoutRepeatedHeadings(draft)).toBe(draft);
  });
});
