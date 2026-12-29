import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readBenchCase } from "../cv-bench/baseline.js";
import { runBenchScenario } from "../cv-bench/run.js";
import { benchScenarios } from "../cv-bench/scenarios.js";
import { loopEvidenceInput, passageGroups, passageGroupsNote } from "./evidence-input.js";
import { sharedEvidenceEnabled, sharedEvidenceSetting } from "./setting.js";

const evidence = [
  ["one", "resume", "Led a billing migration."],
  ["two", "resume", 'Called it "Northwind".'],
  ["three", "notes", "Speaks French."],
].map(
  ([id, sourceId, text], ordinal) =>
    ({
      id,
      sourceId,
      text,
      workspaceId: "workspace",
      ordinal,
      lineStart: ordinal + 1,
      lineEnd: ordinal + 1,
      checksum: "b".repeat(64),
      rank: ordinal,
    }) as ScoredEvidenceChunk,
);
const context = { requirements: [], jobDescription: "A job." } as unknown as ContextSnapshot;

afterEach(() => vi.unstubAllEnvs());

describe("the evidence every call of the writing loop starts with", () => {
  it("is sent as before unless the server asks for the shared form", () => {
    expect(sharedEvidenceEnabled({})).toBe(false);
    expect(sharedEvidenceEnabled({ [sharedEvidenceSetting]: " On " })).toBe(true);
    vi.stubEnv(sharedEvidenceSetting, undefined);
    const sent = loopEvidenceInput("Write.", context, context, evidence);
    expect(sent.systemPrompt).toBe("Write.");
    expect(sent.cache).toEqual({ stableInputMembers: 3 });
    expect(Object.keys(sent.input)).toEqual(["context", "retrievedEvidence", "achievementPlan"]);
    expect(sent.input.retrievedEvidence).toContainEqual({
      id: "one",
      sourceId: "S1",
      lineStart: 1,
      lineEnd: 1,
      text: "Led a billing migration.",
    });
  });

  it("puts the passages before the job, each text whole under its id and source", () => {
    const sent = loopEvidenceInput("Write.", context, context, evidence, undefined, true);
    expect(sent.systemPrompt).toBe(`Write.\n\n${passageGroupsNote}`);
    expect(sent.cache).toEqual({ stableInputMembers: 3, sharedInputMembers: 1 });
    expect(Object.entries(sent.input)[0]).toEqual([
      "retrievedEvidence",
      [
        {
          source: "S1",
          passages: { one: "Led a billing migration.", two: 'Called it "Northwind".' },
        },
        { source: "S2", passages: { three: "Speaks French." } },
      ],
    ]);
  });

  it("keeps the passages' order when a source comes back", () => {
    const passage = (id: string, sourceId: string) => ({
      id,
      sourceId,
      lineStart: 1,
      lineEnd: 1,
      text: id,
    });
    const groups = passageGroups([passage("a", "S1"), passage("b", "S2"), passage("c", "S1")]);
    expect(groups.map(({ source }) => source)).toEqual(["S1", "S2", "S1"]);
  });
});

describe("a person's next job, through the whole pipeline", () => {
  const review = async (job: { readonly job?: "last" } = {}) => {
    const complete = benchScenarios.find(({ id }) => id === "complete");
    if (complete === undefined) throw new Error("The scenario is gone.");
    return runBenchScenario(await readBenchCase(), { ...complete, ...job }, "writing-loop");
  };

  it("starts the writer and the reviewer with the same passages, byte for byte", async () => {
    vi.stubEnv(sharedEvidenceSetting, "on");
    const starts = async (job?: { readonly job: "last" }) => {
      const { calls } = (await review(job)).result;
      return ["cv_edits", "recruiter_review"].map((name) => {
        const input = calls.find(({ outputName }) => outputName === name)?.input ?? {};
        const [[member, passages], [next, context]] = Object.entries(input) as [
          [string, unknown],
          [string, unknown],
        ];
        expect([member, next]).toEqual(["retrievedEvidence", "context"]);
        return { passages: JSON.stringify(passages), context: JSON.stringify(context) };
      });
    };
    const one = await starts();
    const other = await starts({ job: "last" });
    expect(one.map(({ passages }) => passages)).toEqual(other.map(({ passages }) => passages));
    expect(one[0]?.passages).toContain('"E1":');
    expect(one[0]?.context).not.toBe(other[0]?.context);
  }, 60_000);

  it("ends the review as the usual form does", async () => {
    vi.stubEnv(sharedEvidenceSetting, undefined);
    const usual = await review();
    vi.stubEnv(sharedEvidenceSetting, "on");
    const shared = await review();
    expect(shared.draft).toBe(usual.draft);
    expect(shared.outcome).toEqual(usual.outcome);
    const size = ({ result }: typeof usual) =>
      JSON.stringify(
        result.calls.find(({ outputName }) => outputName === "cv_edits")?.input.retrievedEvidence,
      ).length;
    expect(size(shared)).toBeLessThan(size(usual));
  }, 60_000);
});
