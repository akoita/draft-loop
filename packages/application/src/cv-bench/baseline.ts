import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { type BenchCase, benchCaseSchema } from "./case.js";
import type { BenchOutcome } from "./outcome.js";
import type { BenchSettingsName } from "./run.js";

/** The committed fictional case and the outcome each scenario had when last accepted. */

const fixture = (name: string) =>
  fileURLToPath(new URL(`../../../evaluations/fixtures/cv-bench/${name}`, import.meta.url));

export const defaultCasePath = fixture("fictional-ai-engineer.json");
export const baselinePath = fixture("baseline.json");

export type BenchBaseline = Readonly<
  Partial<Record<BenchSettingsName, Readonly<Record<string, BenchOutcome>>>>
>;

export async function readBenchCase(path = defaultCasePath): Promise<BenchCase> {
  return benchCaseSchema.parse(JSON.parse(await readFile(path, "utf8")));
}

export async function readBaseline(): Promise<BenchBaseline> {
  return JSON.parse(await readFile(baselinePath, "utf8")) as BenchBaseline;
}

export async function writeBaseline(baseline: BenchBaseline): Promise<void> {
  await writeFile(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`);
}
