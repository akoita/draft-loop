import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { resumeCvTest, startCvTest } from "./cv-test.js";

const silent = { write: () => undefined };
let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "draft-loop-cv-test-"));
  await writeFile(
    join(folder, "job.md"),
    "# Platform Engineer\n\n- Build TypeScript services with deterministic testing.\n",
  );
  await writeFile(
    join(folder, "career.md"),
    "# Experience\n\n## Platform Engineer, Example Ledger (2020-2024)\n\nBuilt TypeScript services with deterministic testing.\n",
  );
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

const start = (sources: readonly string[]) => ({
  out: join(folder, "run"),
  job: join(folder, "job.md"),
  sources,
  preset: "balanced",
  language: "en",
  maxRounds: 2,
  maxCostUsd: 1,
  fixture: true,
});

describe("CV test run", () => {
  it("drives a run to approval on this machine and keeps it for a resume", async () => {
    const result = await startCvTest(start([join(folder, "career.md")]), silent);

    expect(result).toEqual({ state: "awaiting-approval", costUsd: 0, error: null });
    const out = join(folder, "run");
    expect(await readFile(join(out, "draft.md"), "utf8")).toContain("## Experience");
    expect(JSON.parse(await readFile(join(out, "record.json"), "utf8"))).toMatchObject({
      rounds: [{ number: 1 }, { number: 2 }],
    });
    expect(await resumeCvTest(out, silent)).toEqual(result);
    await expect(startCvTest(start([join(folder, "career.md")]), silent)).rejects.toThrow(
      "is not empty",
    );
  }, 60_000);

  it("refuses a folder with no evidence file before it writes anything", async () => {
    const empty = await mkdtemp(join(folder, "empty-"));
    await expect(startCvTest(start([empty]), silent)).rejects.toThrow(
      "No PDF, Word, Markdown or text evidence file found.",
    );
  });
});
