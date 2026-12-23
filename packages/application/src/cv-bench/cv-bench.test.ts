import { describe, expect, it } from "vitest";

import { readBaseline, readBenchCase } from "./baseline.js";
import { benchCaseSchema, benchEvidence } from "./case.js";
import { outcomeChanges } from "./outcome.js";
import { type BenchSettingsName, benchSettings, runBenchScenario } from "./run.js";
import { benchScenarios } from "./scenarios.js";

const reviewTimeoutMs = 30_000;

describe("the offline CV bench", () => {
  // A failure here means the pipeline now ends a scripted review differently. When that is
  // intended, `pnpm eval:bench --update` accepts it and the baseline's diff shows the effect.
  describe.each(Object.keys(benchSettings) as BenchSettingsName[])("with %s settings", (name) => {
    it.each(benchScenarios.map((scenario) => [scenario.id, scenario] as const))(
      "%s ends as the baseline says",
      async (id, scenario) => {
        const baseline = await readBaseline();
        const { outcome } = await runBenchScenario(await readBenchCase(), scenario, name);
        expect(outcomeChanges(baseline[name]?.[id], outcome)).toEqual([]);
      },
      reviewTimeoutMs,
    );
  });

  it(
    "runs the real steps in order and puts the settings back",
    async () => {
      const scenario = benchScenarios.find(({ id }) => id === "app-line-rejected");
      if (scenario === undefined) throw new Error("The scenario is gone.");
      const before = { ...process.env };
      const { result } = await runBenchScenario(await readBenchCase(), scenario, "staging");
      expect(process.env).toEqual(before);
      const steps = [...new Set(result.calls.map(({ outputName }) => outputName))];
      expect(steps).toEqual([
        "canonical_candidate_profile_extraction",
        "accomplishment_ledger",
        "opportunity_extraction",
        "job_reading",
        "requirement_evidence_grade",
        "application_plan",
        "application_plan_review",
        "author_artifact_proposal",
        "omission_check",
        "draft_critique",
        "author_revision_patch",
      ]);
      expect(new Set(result.calls.map(({ provider }) => provider))).toEqual(
        new Set(["anthropic", "openai"]),
      );
    },
    reviewTimeoutMs,
  );

  it("names what changed between two outcomes", async () => {
    const outcome = (await readBaseline()).staging?.complete;
    if (outcome === undefined) throw new Error("The baseline has no complete outcome.");
    expect(outcomeChanges(outcome, outcome)).toEqual([]);
    expect(outcomeChanges(undefined, outcome)).toEqual(["not in the baseline"]);
    expect(outcomeChanges(outcome, { ...outcome, rounds: 9 })).toEqual([
      `rounds: ${outcome.rounds} -> 9`,
    ]);
  });

  it("refuses a case whose job names an accomplishment it does not hold", async () => {
    const value = await readBenchCase();
    const [job] = value.jobs;
    if (job === undefined) throw new Error("The case has no job.");
    const jobs = [
      { ...job, requirements: [{ id: "x", priority: "high", text: "X", metBy: ["nowhere"] }] },
    ];
    expect(benchCaseSchema.safeParse({ ...value, jobs }).success).toBe(false);
  });

  it("states every accomplishment word for word in the evidence it writes", async () => {
    const value = await readBenchCase();
    const evidence = benchEvidence(value);
    for (const { accomplishments } of [...value.roles, ...value.projects]) {
      for (const { text } of accomplishments) expect(evidence).toContain(`- ${text}.`);
    }
  });
});
