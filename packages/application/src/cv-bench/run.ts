import { type BenchCase, benchJob } from "./case.js";
import { type BenchOutcome, benchOutcome, outcomeDraft } from "./outcome.js";
import { type BenchReviewResult, type BenchSettings, runBenchReview } from "./review.js";
import { type BenchScenario, scenarioAnswers } from "./scenarios.js";

/** The deployments' settings of the steps the bench covers. */
export const benchSettings = {
  /** The accomplishment selection and the app's own additions are on. */
  staging: { selection: true, fill: true, writingLoop: false },
  production: { selection: false, fill: false, writingLoop: false },
  /** Production with the writing loop on; no deployment runs it yet. */
  "writing-loop": { selection: false, fill: false, writingLoop: true },
} as const satisfies Readonly<Record<string, BenchSettings>>;
export type BenchSettingsName = keyof typeof benchSettings;

export const benchRounds = 2;

export interface BenchRun {
  readonly outcome: BenchOutcome;
  readonly result: BenchReviewResult;
  readonly draft: string;
}

export async function runBenchScenario(
  value: BenchCase,
  scenario: BenchScenario,
  settings: BenchSettingsName,
  maxRounds = benchRounds,
): Promise<BenchRun> {
  const benchCase =
    scenario.roleDates === undefined ? value : { ...value, roleDates: scenario.roleDates };
  const job = benchJob(benchCase, scenario.job);
  const result = await runBenchReview({
    benchCase,
    job,
    settings: benchSettings[settings],
    maxRounds,
    answer: scenarioAnswers(scenario, benchCase, job),
  });
  return { outcome: benchOutcome(benchCase, job, result), result, draft: outcomeDraft(result) };
}
