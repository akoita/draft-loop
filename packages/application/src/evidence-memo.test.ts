import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type { JsonObject, ModelResponse } from "@draft-loop/providers";
import { describe, expect, it } from "vitest";

import { buildAuthorArtifact } from "./author-output.js";
import { buildPatchedRevision, type PatchedRevisionInputs } from "./author-targeted-revision.js";
import { rememberedForEvidence } from "./evidence-memo.js";

const manifest = [{ id: "source", path: "/private/resume.md", checksum: "a".repeat(64) }];
const names = ["Kestrel", "Falcon", "Lumen", "Harbor", "Nimbus", "Tundra", "Cobalt", "Quartz"];
const oldLine = (name: string, index: number) =>
  `Built the ${name} Queue in ${2010 + index} for ${index + 11} teams.`;
const newLine = (name: string, index: number) =>
  `Moved the ${name} Queue to Postgres in ${2010 + index}, cutting costs by ${index + 21}%.`;

/** Evidence whose passages count how often they are read. */
function countedEvidence() {
  let reads = 0;
  const evidence = names.map((name, index): ScoredEvidenceChunk => {
    const text = `${oldLine(name, index)}\n${newLine(name, index)}`;
    return {
      id: `chunk-${index}`,
      workspaceId: "workspace",
      sourceId: "source",
      ordinal: index,
      lineStart: index * 3 + 1,
      lineEnd: index * 3 + 2,
      checksum: "b".repeat(64),
      get text() {
        reads += 1;
        return text;
      },
      rank: index + 1,
    };
  });
  return {
    evidence,
    readsOf: <Result>(work: () => Result) => {
      const before = reads;
      const result = work();
      return { result, reads: reads - before };
    },
  };
}

const bullet = (text: string, index: number) => ({
  type: "bullet" as const,
  text,
  claims: [{ text, substantive: true, evidenceChunkIds: [`chunk-${index}`] }],
});

function setUp() {
  const { evidence, readsOf } = countedEvidence();
  const context = {
    language: "en",
    evidenceManifest: manifest,
    outputConstraints: { requiredSections: [] },
  } as unknown as PatchedRevisionInputs["context"];
  const currentArtifact = buildAuthorArtifact({
    proposal: {
      sections: [
        {
          title: "Experience",
          kind: "experience",
          blocks: names.map((name, index) => bullet(oldLine(name, index), index)),
        },
      ],
    },
    executionId: "execution-current",
    context,
    retrievedEvidence: [...evidence],
    createdAt: "2026-10-01T00:00:00.000Z",
  });
  const blocks = currentArtifact.sections[0]?.blocks ?? [];
  const replace = (index: number, text: string) => ({
    op: "replace",
    blockId: blocks[index]?.id ?? "",
    sectionId: null,
    afterBlockId: null,
    block: bullet(text, index),
    findingIds: [],
  });
  const patch = (edits: readonly unknown[], retrievedEvidence: readonly ScoredEvidenceChunk[]) =>
    buildPatchedRevision({ output: { edits } } as unknown as ModelResponse<JsonObject>, {
      executionId: "execution-next",
      context,
      currentArtifact,
      retrievedEvidence,
      acceptedFindingIds: undefined,
    });
  const good = names.map((name, index) => replace(index, newLine(name, index)));
  const bad = good.with(3, replace(3, "Managed 700 accountants at Zanzibar Holdings since 1999."));
  return { evidence, readsOf, patch, good, bad };
}

describe("rememberedForEvidence", () => {
  it("works an answer out once per evidence, check and inputs", () => {
    const { evidence } = setUp();
    let calls = 0;
    const ask = (from: readonly ScoredEvidenceChunk[], name: string, input: string) =>
      rememberedForEvidence(from, name, [input], () => {
        calls += 1;
        return `${name}:${input}`;
      });

    expect(ask(evidence, "check", "line")).toBe("check:line");
    expect(ask(evidence, "check", "line")).toBe("check:line");
    expect(calls).toBe(1);
    expect(ask(evidence, "check", "other line")).toBe("check:other line");
    expect(ask(evidence, "other check", "line")).toBe("other check:line");
    // Another run's evidence never sees this one's answers.
    expect(ask([...evidence], "check", "line")).toBe("check:line");
    expect(calls).toBe(4);
  });
});

describe("a patch with an edit that cannot be used (#4143)", () => {
  it("keeps exactly the edits that pass when each is checked against fresh evidence", () => {
    const { evidence, patch, bad } = setUp();
    const alone = bad.filter((edit) => patch([edit], [...evidence]).ok);
    expect(alone).toHaveLength(names.length - 1);

    const outcome = patch(bad, [...evidence]);
    const expected = patch(alone, [...evidence]);
    if (!outcome.ok || !expected.ok) throw new Error("the patch was refused");
    expect(outcome.droppedEdits).toBe(1);
    const lines = (artifact: typeof outcome.artifact) => ({
      blocks: artifact.sections.map(({ blocks }) => blocks),
      claims: artifact.claims,
    });
    expect(lines(outcome.artifact)).toEqual(lines(expected.artifact));
  });

  it("does not read the evidence again for every edit it tries", () => {
    const { evidence, readsOf, patch, good, bad } = setUp();
    const whole = readsOf(() => patch(good, [...evidence]));
    const tried = readsOf(() => patch(bad, [...evidence]));
    expect(whole.result.ok && tried.result.ok).toBe(true);
    // Ten checks of the draft instead of one; without the kept answers this is ten times as many.
    expect(tried.reads).toBeLessThan(whole.reads * 4);
  });
});
