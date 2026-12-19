import { describe, expect, it } from "vitest";

import { withNamedFigureEvidence } from "./cv-selection-fill-figures.js";

type Action = Parameters<typeof withNamedFigureEvidence>[0];
type Facts = Parameters<typeof withNamedFigureEvidence>[2];

const source = { sourceId: "notes", versionId: "v1", kind: "candidate-provided" };
const action = {
  basis: "quoted",
  value: "Built a stack of React 19, Electron 43 and Node.js 24.5.0",
  excerpt: "The stack is React 19, Vite,",
  source,
} as unknown as Action;
const evidence = [
  {
    sourcePath: "career-profile/source/notes",
    locator: "version:v1",
    excerpt: "The stack is React 19, Vite,",
  },
];
const fact = (id: string, quote: string, kind = "candidate-provided") => ({
  id,
  value: "stack",
  provenance: [{ ...source, kind, quote }],
});

describe("evidence for a named figure past the end of an entry's quote", () => {
  it("cites the candidate's passages that state each unshown named figure", () => {
    const facts: Facts = [
      fact("f1", "Desktop shell: Electron 43 with a preload bridge."),
      fact("f2", "Runs on Node.js 24.5.0 and pnpm."),
    ];
    const cited = withNamedFigureEvidence(action, evidence, facts);
    expect(cited.map(({ excerpt }) => excerpt)).toEqual([
      "The stack is React 19, Vite,",
      "Desktop shell: Electron 43 with a preload bridge.",
      "Runs on Node.js 24.5.0 and pnpm.",
    ]);
    expect(cited[1]).toMatchObject({
      sourcePath: "career-profile/source/notes",
      locator: "version:v1",
    });
  });

  it("changes nothing when one figure is stated nowhere with its name", () => {
    const facts: Facts = [
      fact("f1", "Desktop shell: Electron 43 with a preload bridge."),
      // The same number under another name, and the right name on a public page, prove nothing.
      fact("f2", "Ran 24.5.0 builds a day."),
      fact("f3", "Runs on Node.js 24.5.0.", "public-page"),
    ];
    expect(withNamedFigureEvidence(action, evidence, facts)).toBe(evidence);
  });

  it("leaves evidence that already shows every figure, and an entry with none", () => {
    const shown = [{ ...evidence[0], excerpt: "React 19, Electron 43 and Node.js 24.5.0" }];
    expect(withNamedFigureEvidence(action, shown as typeof evidence, [])).toBe(shown);
    expect(withNamedFigureEvidence(action, [], [fact("f1", "Electron 43")])).toEqual([]);
  });
});
