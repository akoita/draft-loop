#!/usr/bin/env node
// Runs the fictional full-CV cohorts through ordinary author–critic rounds for failure labelling
// (#1105). Each round is one CV test run with --max-rounds 1. Drafts and findings are written to a
// private directory outside the repository; only labels go back into the repository.
//
// Dry run, no provider call:   node scripts/failure-taxonomy-rounds.mjs --out ~/ftx --fixture
// Paid run (needs the owner's go, keys in the environment):
//   node scripts/failure-taxonomy-rounds.mjs --out ~/ftx --preset economy --total-cap-usd 3
import { execFileSync } from "node:child_process";
import console from "node:console";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

const repository = resolve(import.meta.dirname, "..");
const fixtures = join(repository, "packages/evaluations/fixtures");
const cvTest = join(repository, "apps/worker/src/cv-test-command.ts");

/** Repetitions per case: the non-tech cases get one more so they hold 16 of 40 rounds. */
const repetitions = { "non-tech-cv-cohort": 4 };
const defaultRepetitions = 3;

const { values } = parseArgs({
  options: {
    out: { type: "string" },
    preset: { type: "string", default: "economy" },
    fixture: { type: "boolean", default: false },
    "per-run-cap-usd": { type: "string", default: "0.07" },
    "total-cap-usd": { type: "string", default: "3" },
    only: { type: "string" },
    repetitions: { type: "string" },
  },
});
if (values.out === undefined) throw new Error("--out <private directory> is required.");
const out = resolve(values.out);
if (out.startsWith(repository)) throw new Error("--out must be outside the repository.");
const perRunCap = Number(values["per-run-cap-usd"]);
const totalCap = Number(values["total-cap-usd"]);

const cases = readdirSync(fixtures)
  .filter((cohort) => cohort.endsWith("-cohort"))
  .flatMap((cohort) =>
    readdirSync(join(fixtures, cohort))
      .filter((name) => name.startsWith("case-"))
      .map((name) => ({ cohort, name, directory: join(fixtures, cohort, name) })),
  )
  .filter(({ name }) => values.only === undefined || values.only.split(",").includes(name));

const run = (args) =>
  execFileSync(process.execPath, ["--import", "tsx", cvTest, ...args], {
    cwd: repository,
    encoding: "utf8",
  });

/** The members a label or a judge reads, in the shape earlier rounds were saved in. */
function collect(workspace) {
  const path = join(workspace, "result.json");
  if (!existsSync(path)) return { run: null, models: null, artifact: null, findings: [] };
  const { state, costUsd, error, models, artifact, findings } = JSON.parse(
    readFileSync(path, "utf8"),
  );
  const identity = (side) => ({
    modelId: side?.modelId,
    promptTemplateVersion: side?.promptTemplateVersion,
  });
  return {
    run: { state, total_cost_usd: costUsd, last_error: error },
    models:
      models === null ? null : { author: identity(models.author), critic: identity(models.critic) },
    artifact,
    findings: findings.map(({ code, category, severity, message, requirementId }) => ({
      code,
      category,
      severity,
      message,
      requirement_id: requirementId ?? null,
    })),
  };
}

mkdirSync(out, { recursive: true });
// Earlier rounds in --out count toward the total cap, so a resumed run keeps the same ceiling.
let spent = readdirSync(out)
  .map((name) => join(out, name, "round.json"))
  .filter((path) => existsSync(path))
  .reduce(
    (sum, path) => sum + Number(JSON.parse(readFileSync(path, "utf8")).run?.total_cost_usd ?? 0),
    0,
  );
const summary = [];
rounds: for (const testCase of cases) {
  const count =
    values.repetitions === undefined
      ? (repetitions[testCase.cohort] ?? defaultRepetitions)
      : Number(values.repetitions);
  for (let repetition = 1; repetition <= count; repetition += 1) {
    const id = `${testCase.name}-r${repetition}`;
    const roundDirectory = join(out, id);
    if (existsSync(join(roundDirectory, "round.json"))) continue;
    if (!values.fixture && spent + perRunCap > totalCap) {
      console.log(`stop: ${spent.toFixed(4)} spent, next round could pass the ${totalCap} cap`);
      break rounds;
    }
    const workspace = join(roundDirectory, "workspace");
    // A round without round.json was interrupted: it starts again.
    rmSync(roundDirectory, { recursive: true, force: true });
    mkdirSync(roundDirectory, { recursive: true });
    let status;
    try {
      status = run([
        "--out",
        workspace,
        "--job",
        join(testCase.directory, "job-description.md"),
        "--sources",
        join(testCase.directory, "candidate-profile.md"),
        "--preset",
        values.preset,
        "--max-rounds",
        "1",
        "--max-cost-usd",
        String(perRunCap),
        values.fixture ? "--fixture" : "--allow-provider-data",
      ]);
    } catch (error) {
      status = String(error.stdout ?? error.message);
      console.log(`${id}: run failed: ${String(error.message).split("\n")[0]}`);
    }
    const collected = collect(workspace);
    const cost = Number(collected.run?.total_cost_usd ?? 0);
    spent += cost;
    writeFileSync(
      join(roundDirectory, "round.json"),
      `${JSON.stringify({ id, cohort: testCase.cohort, caseName: testCase.name, repetition, status, ...collected }, null, 2)}\n`,
    );
    summary.push({
      id,
      state: collected.run?.state ?? "none",
      cost,
      findings: collected.findings.length,
    });
    console.log(
      `${id}: state=${collected.run?.state} cost=${cost.toFixed(4)} total=${spent.toFixed(4)}`,
    );
  }
}
writeFileSync(join(out, "summary.json"), `${JSON.stringify({ spent, summary }, null, 2)}\n`);
console.log(`done: ${summary.length} rounds, ${spent.toFixed(4)} USD`);
