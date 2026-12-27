import { resolve } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

import { resumeCvTest, startCvTest } from "./cv-test.js";

/*
 * `pnpm cv:test`: one CV run on this machine through the server's code, for comparing changes to
 * the writing. Paid unless --fixture is given. See docs/evaluation/cv-test.md.
 */

const { values: options } = parseArgs({
  // pnpm passes its own `--` separator through.
  args: process.argv.slice(2).filter((argument) => argument !== "--"),
  options: {
    out: { type: "string" },
    job: { type: "string" },
    sources: { type: "string", multiple: true },
    preset: { type: "string", default: "balanced" },
    language: { type: "string", default: "en" },
    "max-rounds": { type: "string", default: "2" },
    "max-cost-usd": { type: "string" },
    fixture: { type: "boolean", default: false },
    resume: { type: "boolean", default: false },
    revise: { type: "boolean", default: false },
    "allow-provider-data": { type: "boolean", default: false },
  },
});

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

/** A path as the person typed it: pnpm runs the script from the repository root. */
const path = (value: string) => resolve(process.env.INIT_CWD ?? process.cwd(), value);
const io = { write: (line: string) => void process.stdout.write(`${line}\n`) };

if (options.out === undefined) fail("--out <folder> is required.");
if (!options.fixture && !options["allow-provider-data"]) {
  fail("A paid run sends the evidence to the providers: add --allow-provider-data, or --fixture.");
}
const out = path(options.out);

/** The cost limit the person gave, if any. */
function costLimit(): number | undefined {
  const given = options["max-cost-usd"];
  if (given === undefined) return undefined;
  const limit = Number(given);
  return limit > 0 ? limit : fail("--max-cost-usd is an amount above zero.");
}

async function start() {
  if (options.job === undefined || options.sources === undefined)
    fail("--job <file> and --sources <file or folder> are required.");
  const maxCostUsd = costLimit() ?? (options.fixture ? 1 : undefined);
  if (maxCostUsd === undefined) fail("--max-cost-usd <amount> is required for a paid run.");
  const maxRounds = Number(options["max-rounds"]);
  if (!Number.isInteger(maxRounds) || maxRounds < 1) fail("--max-rounds is a whole number.");
  return startCvTest(
    {
      out,
      job: path(options.job),
      sources: options.sources.map(path),
      preset: options.preset,
      language: options.language,
      maxRounds,
      maxCostUsd,
      fixture: options.fixture,
    },
    io,
  );
}

const { resume, revise } = options;
const result = await (resume || revise
  ? resumeCvTest(out, io, { revise, maxCostUsd: costLimit() })
  : start()
).catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
io.write(
  `${result.state}${result.error === null ? "" : ` (${result.error})`}, $${result.costUsd.toFixed(2)}, in ${out}`,
);
process.exitCode = result.error === null ? 0 : 1;
