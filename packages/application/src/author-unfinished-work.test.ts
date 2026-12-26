import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { unfinishedWorkUnclearCode, withUnfinishedWorkLabels } from "./author-unfinished-work.js";
import { unfinishedStatusOf } from "./unfinished-work-marks.js";

const englishCard = `## Northwind assistant
- Evaluation suite with 40 cases for tool calls
- Session memory with recall by topic (in progress)
- Set work-in-progress limits for the support team
- Prototype search service running on staging`;
const frenchCard = `## Assistant Northwind
- Suite d'évaluation de 40 cas pour les appels d'outils
- Mémoire des sessions avec rappel par sujet (en cours)`;

function draft(
  language: string,
  lines: readonly (readonly { text: string; excerpt: string }[])[],
  kind = "projects",
): DraftArtifact {
  return {
    language,
    sections: [
      {
        id: "s1",
        title: "Projects",
        kind,
        order: 0,
        blocks: lines.map((claims, index) => ({
          id: `b${index}`,
          type: "bullet",
          text: claims.map(({ text }) => text).join(" "),
          claimIds: claims.map((_, at) => `c${index}-${at}`),
        })),
      },
    ],
    claims: lines.flatMap((claims, index) =>
      claims.map(({ text, excerpt }, at) => ({
        id: `c${index}-${at}`,
        text,
        sectionId: "s1",
        blockId: `b${index}`,
        substantive: true,
        evidence: [{ sourceId: "card", excerpt }],
      })),
    ),
  } as unknown as DraftArtifact;
}
const textsOf = (artifact: DraftArtifact) =>
  artifact.sections.flatMap(({ blocks }) => blocks.map(({ text }) => text));

describe("withUnfinishedWorkLabels", () => {
  it("labels the unfinished item and leaves finished work beside it alone", () => {
    const result = withUnfinishedWorkLabels(
      draft("en", [
        [{ text: "Built session memory that recalls past work by topic.", excerpt: englishCard }],
        [{ text: "Built a suite of 40 evaluation cases for tool calls.", excerpt: englishCard }],
        [{ text: "Set work-in-progress limits for the support team.", excerpt: englishCard }],
        [{ text: "Built a prototype search service on staging.", excerpt: englishCard }],
      ]),
    );
    expect(textsOf(result.artifact)).toEqual([
      "Built session memory that recalls past work by topic (in progress).",
      "Built a suite of 40 evaluation cases for tool calls.",
      "Set work-in-progress limits for the support team.",
      "Built a prototype search service on staging.",
    ]);
    expect(result.artifact.claims[0]?.text).toBe(textsOf(result.artifact)[0]);
    expect(result).toMatchObject({ labelled: 1, findings: [] });
  });

  it("labels in the CV's language, whichever language the source is in", () => {
    const line = "Conception d'une mémoire des sessions avec rappel par sujet.";
    for (const excerpt of [frenchCard, englishCard]) {
      const { artifact } = withUnfinishedWorkLabels(draft("fr", [[{ text: line, excerpt }]]));
      expect(textsOf(artifact)).toEqual([
        "Conception d'une mémoire des sessions avec rappel par sujet (en cours).",
      ]);
    }
  });

  it("puts a label back after a revision removed it, and never adds a second one", () => {
    const line = { text: "Built session memory with recall by topic.", excerpt: englishCard };
    const first = withUnfinishedWorkLabels(draft("en", [[line]])).artifact;
    expect(withUnfinishedWorkLabels(first)).toEqual({ artifact: first, labelled: 0, findings: [] });
    const revised = draft("en", [[{ ...line, text: "Session memory with recall by topic" }]]);
    expect(textsOf(withUnfinishedWorkLabels(revised).artifact)).toEqual([
      "Session memory with recall by topic (in progress)",
    ]);
  });

  it("labels only the unfinished claim of a line that states two pieces of work", () => {
    const { artifact } = withUnfinishedWorkLabels(
      draft("en", [
        [
          { text: "Built session memory with recall by topic.", excerpt: englishCard },
          { text: "Wrote an evaluation suite with 40 cases.", excerpt: englishCard },
        ],
      ]),
    );
    expect(textsOf(artifact)).toEqual([
      "Built session memory with recall by topic (in progress). Wrote an evaluation suite with 40 cases.",
    ]);
  });

  it("labels a planned certification", () => {
    const excerpt = "Globex Cloud Architect certification (planned for March)\nGlobex SQL badge";
    const { artifact } = withUnfinishedWorkLabels(
      draft("en", [[{ text: "Globex Cloud Architect certification", excerpt }]], "certifications"),
    );
    expect(textsOf(artifact)).toEqual(["Globex Cloud Architect certification (planned)"]);
  });

  it("warns instead when finished work fits the line as well", () => {
    const excerpt = "- Session memory for agents (in progress)\n- Session memory for chat";
    const input = draft("en", [[{ text: "Built session memory.", excerpt }]]);
    const result = withUnfinishedWorkLabels(input);
    expect(result.artifact).toBe(input);
    expect(result.findings).toMatchObject([
      { code: unfinishedWorkUnclearCode, severity: "warning", sectionId: "s1" },
    ]);
  });

  it("leaves lists of skills alone", () => {
    const input = draft(
      "en",
      [[{ text: "Session memory, recall", excerpt: englishCard }]],
      "skills",
    );
    expect(withUnfinishedWorkLabels(input).artifact).toBe(input);
  });
});

describe("unfinishedStatusOf", () => {
  it.each([
    ["Status: in progress. Session memory", "Session memory", undefined],
    ["The session memory is not yet finished.", "Built the session memory", "in-progress"],
    ["Session memory - work in progress", "Built the session memory", "in-progress"],
    [
      "Le module de facturation est en cours de développement.",
      "Module de facturation",
      "in-progress",
    ],
    ["Observability (in progress)", "Added observability", "unclear"],
    [
      "Session memory, with recall of past decisions (in progress)",
      "Session memory with recall of past decisions",
      "in-progress",
    ],
    [
      "Evaluation suite, Voice mode (planned) and Session memory",
      "Built the evaluation suite",
      undefined,
    ],
    ["Evaluation suite, Voice mode (planned) and Session memory", "Added a voice mode", "planned"],
    ["## Session Memory (In Progress)", "Built the session memory", "in-progress"],
    [
      "Agent memory (in progress): taste signals in a database",
      "Taste signals from the database feed recommendations",
      "unclear",
    ],
    ["Handled the migration in progress reports", "Handled the migration", undefined],
  ])("reads %j for %j", (passage, line, expected) => {
    expect(unfinishedStatusOf(line, [passage])).toBe(expected);
  });

  it("applies a heading's status to the lines under it, up to the next heading", () => {
    const card =
      "### Voice mode (in progress)\n- Speech capture in the browser\n\n### Search\n- Keyword search over notes";
    expect(unfinishedStatusOf("Speech capture in the browser", [card])).toBe("in-progress");
    expect(unfinishedStatusOf("Keyword search over notes", [card])).toBeUndefined();
  });
});
