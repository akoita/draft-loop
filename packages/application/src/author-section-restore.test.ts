import { emptyFactUsageSettings, factUsageKey } from "@draft-loop/domain/fact-usage";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import {
  restoreMissingSections,
  sectionFactsOf,
  sectionRestoredFindings,
} from "./author-section-restore.js";

// Fictional facts and drafts only.
const fact = (
  id: string,
  category: string,
  value: string,
  options: { subjectId?: string; quote?: string; kind?: string } = {},
) => ({
  id,
  category,
  field: category,
  value,
  ...(options.subjectId === undefined ? {} : { subjectId: options.subjectId }),
  provenance: [
    {
      sourceId: "source-1",
      versionId: "version-1",
      kind: options.kind ?? "candidate-provided",
      ...(options.quote === undefined ? {} : { quote: options.quote }),
    },
  ],
});
const profile = [
  fact("k1", "skill", "Go"),
  fact("k2", "skill", "Postgres"),
  fact("k3", "skill", "Kubernetes"),
  fact("k4", "skill", "go"),
  fact("k5", "skill", "Rust", { kind: "inferred" }),
  fact("k6", "skill", "Managed 40 services", { quote: "Managed many services." }),
  fact("d1", "education", "MSc Computer Science", { subjectId: "degree-1" }),
  fact("d2", "education", "Example University", { subjectId: "degree-1" }),
  fact("d3", "education", "BSc Mathematics", { subjectId: "degree-2" }),
  fact("r1", "role", "Engineer", { subjectId: "role-1" }),
] as never;
const facts = sectionFactsOf(profile, emptyFactUsageSettings);

const draft = (sections: { id: string; kind: string; title: string; blocks?: unknown[] }[]) =>
  ({
    id: "artifact-1",
    sections: sections.map((section, order) => ({ blocks: [], ...section, order })),
    claims: [],
  }) as unknown as DraftArtifact;
const line = { id: "b1", type: "bullet", text: "Built the ledger.", claimIds: [] };
const experience = { id: "experience", kind: "experience", title: "Experience", blocks: [line] };

describe("sectionFactsOf (#3914)", () => {
  it("keeps sourced section facts whose figures their sources show", () => {
    expect(facts.map(({ id }) => id)).toEqual(["k1", "k2", "k3", "k4", "d1", "d2", "d3"]);
  });

  it("leaves out a fact the usage levels keep off the CV", () => {
    const usage = {
      ...emptyFactUsageSettings,
      sections: { education: "interview-only" },
      facts: {
        [factUsageKey({ category: "skill", field: "skill", value: "Postgres" })]: "never-say",
      },
    } as never;
    expect(sectionFactsOf(profile, usage).map(({ id }) => id)).toEqual(["k1", "k3", "k4"]);
  });
});

describe("restoreMissingSections (#3914)", () => {
  it("writes the left-out sections with cited claims, job-named skills first", () => {
    const { artifact, restored } = restoreMissingSections(
      draft([experience]),
      facts,
      ["Experience", "Technical Skills", "Education", "Languages"],
      "We run Kubernetes and Postgres in production.",
    );
    expect(restored).toEqual(["Technical Skills", "Education"]);
    const [, skills, education] = artifact.sections;
    expect(skills).toMatchObject({
      id: "section-added-skills",
      kind: "skills",
      title: "Technical Skills",
      order: 1,
    });
    expect(skills?.blocks.map(({ text }) => text)).toEqual(["Postgres, Kubernetes, Go"]);
    expect(education?.blocks.map(({ text }) => text)).toEqual([
      "MSc Computer Science, Example University",
      "BSc Mathematics",
    ]);
    const claim = artifact.claims.find(({ blockId }) => blockId === "section-added-skills-1");
    expect(claim).toMatchObject({ substantive: true, status: "unverified" });
    expect(claim?.evidence).toHaveLength(3);
    expect(claim?.evidence[0]).toMatchObject({
      sourcePath: "career-profile/source/source-1",
      locator: "version:version-1",
    });
  });

  it("keeps a section the draft holds and replaces an empty one", () => {
    const held = draft([
      experience,
      { id: "s", kind: "skills", title: "Skills", blocks: [line] },
      { id: "e", kind: "education", title: "Education" },
    ]);
    const { artifact, restored } = restoreMissingSections(held, facts, ["Skills", "Education"]);
    expect(restored).toEqual(["Education"]);
    expect(artifact.sections.map(({ id }) => id)).toEqual([
      "experience",
      "s",
      "section-added-education",
    ]);
    expect(restoreMissingSections(artifact, facts, ["Skills", "Education"]).restored).toEqual([]);
  });

  it("adds nothing when the profile states nothing for the section", () => {
    const start = draft([experience]);
    expect(restoreMissingSections(start, [], ["Skills"])).toEqual({
      artifact: start,
      restored: [],
    });
    expect(sectionRestoredFindings([])).toEqual([]);
    expect(sectionRestoredFindings(["Skills"])[0]).toMatchObject({
      code: "required-section-added",
      severity: "warning",
    });
  });
});
