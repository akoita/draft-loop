import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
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
    expect(await readdir(join(out, "drafts"))).toEqual(["v1.md", "v1.pdf", "v2.md", "v2.pdf"]);
    expect(JSON.parse(await readFile(join(out, "result.json"), "utf8"))).toMatchObject({
      steps: [
        { round: 1, step: "author", review: null },
        { round: 1, step: "critic", review: { findings: [{ code: "unsupported-claim" }] } },
        { round: 2, step: "revision", review: null },
        { round: 2, step: "critic", review: { findings: [] } },
      ],
      spans: expect.arrayContaining([
        expect.objectContaining({ seconds: expect.any(Number), status: "ok" }),
      ]),
    });
    expect(await resumeCvTest(out, silent)).toEqual(result);
    await expect(startCvTest(start([join(folder, "career.md")]), silent)).rejects.toThrow(
      "is not empty",
    );
  }, 60_000);

  it("corrects a run that waits for approval with a round left", async () => {
    const out = join(folder, "run");
    // The first review has a blocking finding, so two of the three rounds are used.
    await startCvTest({ ...start([join(folder, "career.md")]), maxRounds: 3 }, silent);
    const budgets: string[] = [];
    const io = { write: (line: string) => void budgets.push(line) };
    await resumeCvTest(out, io, { revise: true, maxCostUsd: 2 });

    expect(JSON.parse(await readFile(join(out, "record.json"), "utf8"))).toMatchObject({
      rounds: [{ number: 1 }, { number: 2 }, { number: 3 }],
    });
    expect(budgets.join("\n")).toContain("3 rounds, US$2");
    await expect(resumeCvTest(out, silent, { revise: true })).rejects.toThrow(
      "Maximum round limit reached",
    );
  }, 60_000);

  it("refuses a folder with no evidence file before it writes anything", async () => {
    const empty = await mkdtemp(join(folder, "empty-"));
    await expect(startCvTest(start([empty]), silent)).rejects.toThrow(
      "No PDF, Word, Markdown or text evidence file found.",
    );
  });
});
