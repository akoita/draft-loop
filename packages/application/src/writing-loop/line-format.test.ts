import { describe, expect, it } from "vitest";

import { buildArtifactAsWritten } from "../author-output.js";
import {
  type CvDraft,
  emptyDraft,
  type LineEdit,
  linesOf,
  proposalOfDraft,
  readWriterEdits,
  withEdit,
  withoutLines,
  withSections,
  writerEditsJsonSchema,
} from "./line-format.js";

const sections = [
  { id: "S1", title: "Profil", kind: "summary" as const },
  { id: "S2", title: "Expérience", kind: "experience" as const },
];
const edit = (id: string, section: string, text: string, after = ""): LineEdit => ({
  id,
  section,
  after,
  type: "paragraph",
  text,
  sources: ["passage-1"],
});
const reason = { kind: "number" as const, value: "9", message: '"9" is nowhere in the evidence.' };
const texts = (draft: CvDraft, section: string) => linesOf(draft, section).map(({ text }) => text);
const start = ["un", "deux", "trois"].reduce(
  (draft, text, index) => withEdit(draft, edit(`L${index + 1}`, "S2", text)),
  withSections(emptyDraft, sections),
);

describe("the CV under way", () => {
  it("places lines at the end, at the top of a section and after a line", () => {
    const draft = [
      edit("L4", "S2", "après un", "L1"),
      edit("L5", "S2", "en tête", "S2"),
      edit("L6", "S1", "profil"),
    ].reduce((current, next) => withEdit(current, next), start);
    expect(texts(draft, "S2")).toEqual(["en tête", "un", "après un", "deux", "trois"]);
    expect(texts(draft, "S1")).toEqual(["profil"]);
  });

  it("keeps the place of a refused line for its correction", () => {
    const refused = withEdit(start, edit("L4", "S2", "9 fois", "L1"), [reason]);
    expect(texts(refused, "S2")).toEqual(["un", "deux", "trois"]);
    const corrected = withEdit(refused, edit("L4", "S2", "corrigé"));
    expect(texts(corrected, "S2")).toEqual(["un", "corrigé", "deux", "trois"]);
    expect(corrected.slots.some((slot) => slot.refused !== undefined)).toBe(false);
  });

  it("leaves the standing line when its replacement is refused", () => {
    const refused = withEdit(start, edit("L2", "S2", "9 fois"), [reason]);
    expect(texts(refused, "S2")).toEqual(["un", "deux", "trois"]);
    expect(refused.slots[1]?.refused?.line.text).toBe("9 fois");
  });

  it("moves a line only when the edit names another place", () => {
    expect(texts(withEdit(start, edit("L1", "S2", "un bis")), "S2")[0]).toBe("un bis");
    expect(texts(withEdit(start, edit("L1", "S2", "un", "L3")), "S2")).toEqual([
      "deux",
      "trois",
      "un",
    ]);
  });

  it("never loses lines because a section was left out of the list", () => {
    const draft = withSections(start, [{ id: "S3", title: "Langues", kind: "languages" }]);
    expect(draft.sections.map(({ id }) => id)).toEqual(["S3", "S2"]);
  });
});

describe("the writer's answer", () => {
  it("names only the passages of the request and requires every field", () => {
    const schema = JSON.stringify(writerEditsJsonSchema(["E1", "E2"]));
    expect(schema).toContain('"enum":["E1","E2"]');
    expect(schema).toContain('"required":["id","section","after","type","text","sources"]');
    expect(schema).not.toContain("$schema");
    expect(() => readWriterEdits({ sections: [], lines: [] })).toThrow();
  });
});

describe("the finished CV", () => {
  it("holds the standing lines word for word, one claim each, and no empty section", () => {
    const draft = withEdit(withoutLines(start, ["L3"]), edit("L4", "S1", "9 fois"), [reason]);
    const artifact = buildArtifactAsWritten({
      proposal: proposalOfDraft(draft),
      executionId: "execution-1",
      context: {
        language: "fr",
        evidenceManifest: [{ id: "source-1", path: "cv.md", checksum: "a".repeat(64) }],
      },
      retrievedEvidence: [
        {
          id: "passage-1",
          workspaceId: "workspace-1",
          sourceId: "source-1",
          ordinal: 0,
          lineStart: 1,
          lineEnd: 2,
          text: "one two three",
          checksum: "b".repeat(64),
          rank: 1,
        },
      ],
      createdAt: "2026-12-26T20:00:00.000Z",
    });
    expect(artifact.sections.map(({ title }) => title)).toEqual(["Expérience"]);
    expect(artifact.sections[0]?.blocks.map(({ text }) => text)).toEqual(["un", "deux"]);
    expect(artifact.claims.map(({ text, evidence }) => [text, evidence[0]?.locator])).toEqual([
      ["un", "line:1-2"],
      ["deux", "line:1-2"],
    ]);
  });
});
