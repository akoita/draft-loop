import { mkdir, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { closeTestStorage } from "../embedded-test-support.js";
import { readBaseline, readBenchCase, writeBaseline } from "./baseline.js";
import { type BenchOutcome, outcomeChanges } from "./outcome.js";
import { type BenchRun, type BenchSettingsName, benchSettings, runBenchScenario } from "./run.js";
import { benchScenarios } from "./scenarios.js";

/*
 * `pnpm eval:bench`: full CV reviews on this machine with scripted model answers, compared with
 * the accepted outcomes. No key, network or paid call. See docs/evaluation/cv-bench.md.
 */

const { values: options } = parseArgs({
  // pnpm passes its own `--` separator through.
  args: process.argv.slice(2).filter((argument) => argument !== "--"),
  options: {
    scenario: { type: "string", multiple: true },
    settings: { type: "string" },
    case: { type: "string" },
    out: { type: "string" },
    update: { type: "boolean", default: false },
    list: { type: "boolean", default: false },
  },
});

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

const print = (line: string) => process.stdout.write(`${line}\n`);

if (options.list) {
  for (const { id, about } of benchScenarios) print(`${id.padEnd(22)}${about}`);
  process.exit(0);
}

const settingsNames = Object.keys(benchSettings) as BenchSettingsName[];
const settings =
  options.settings === undefined
    ? settingsNames
    : settingsNames.filter((name) => name === options.settings);
if (settings.length === 0) fail(`--settings is one of ${settingsNames.join(", ")}.`);
const wanted = options.scenario ?? benchScenarios.map(({ id }) => id);
const scenarios = benchScenarios.filter(({ id }) => wanted.includes(id));
if (scenarios.length !== new Set(wanted).size) {
  fail("Unknown scenario. `pnpm eval:bench --list` names them.");
}
if (options.case !== undefined && options.update) {
  fail("--update accepts outcomes of the committed case only; leave --case out.");
}

const repository = fileURLToPath(new URL("../../../../", import.meta.url));
const out = options.out === undefined ? undefined : resolve(options.out);
if (out !== undefined && options.case !== undefined) {
  const inside = relative(repository, out);
  if (!inside.startsWith("..") && !isAbsolute(inside)) {
    fail("With --case, --out must be outside the repository: the drafts repeat that case's text.");
  }
}

const counts = (value: Readonly<Record<string, number>>) =>
  Object.entries(value)
    .map(([code, count]) => `${code} ${count}`)
    .join(", ") || "none";

function report(name: string, { outcome, result }: BenchRun) {
  const cost = result.run.totalCostUsd;
  print(`\n${name}: ${outcome.state}${outcome.error === null ? "" : ` (${outcome.error})`}`);
  print(
    `  rounds ${outcome.rounds}${outcome.keptVersion === null ? "" : ` (kept version ${outcome.keptVersion})`}, revisions ${outcome.revisions.join(", ") || "none"}, failed author calls ${outcome.failedAuthorCalls.length}`,
  );
  print(`  blocking: ${counts(outcome.blocking)}`);
  print(
    `  accomplishments ${outcome.accomplishments}, requirements ${outcome.requirements}, roles ${outcome.roles}, words ${outcome.words}`,
  );
  if (outcome.misplaced.length > 0) {
    print(`  under the wrong heading: ${outcome.misplaced.join(", ")}`);
  }
  print(`  model calls ${result.calls.length}, about $${cost.toFixed(3)} at list prices`);
}

async function save(folder: string, { outcome, result, draft }: BenchRun) {
  await mkdir(folder, { recursive: true });
  const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
  await writeFile(join(folder, "draft.md"), draft);
  await writeFile(join(folder, "findings.json"), json(result.run.findings));
  await writeFile(join(folder, "outcome.json"), json(outcome));
  await writeFile(join(folder, "model-calls.json"), json(result.calls));
}

const benchCase = await readBenchCase(options.case);
const baseline = await readBaseline().catch(() => ({}) as Awaited<ReturnType<typeof readBaseline>>);
const accepted: Record<string, Record<string, BenchOutcome>> = {};
const changed: string[] = [];
for (const name of settings) {
  accepted[name] = { ...baseline[name] };
  for (const scenario of scenarios) {
    const run = await runBenchScenario(benchCase, scenario, name);
    const label = `${name} / ${scenario.id}`;
    report(label, run);
    if (out !== undefined) await save(join(out, name, scenario.id), run);
    if (options.case !== undefined) continue;
    const changes = outcomeChanges(baseline[name]?.[scenario.id], run.outcome);
    for (const change of changes) print(`  CHANGED ${change}`);
    if (changes.length > 0) changed.push(label);
    accepted[name][scenario.id] = run.outcome;
  }
}

if (options.update) {
  await writeBaseline({ ...baseline, ...accepted });
  print(`\nBaseline updated: ${changed.length} outcome(s) changed.`);
} else if (changed.length > 0) {
  print(`\n${changed.length} outcome(s) differ from the baseline: ${changed.join("; ")}.`);
  print("If the change is intended, run `pnpm eval:bench --update` and commit the baseline.");
  process.exitCode = 1;
} else if (options.case === undefined) {
  print("\nEvery outcome matches the baseline.");
}
await closeTestStorage();
