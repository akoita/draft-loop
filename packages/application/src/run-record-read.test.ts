import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runRecordSchema } from "@draft-loop/schemas/run-record";
import type { DecisionRecord } from "@draft-loop/storage";
import { afterEach, describe, expect, it } from "vitest";
import { createApplicationService } from "./index.js";
import { createLocalApplicationDriver } from "./local.js";
import { decisionsByRoundPlace, readRunRecord } from "./run-record-read.js";

function decision(
  createdAt: string,
  roundId: string | null,
  payload: DecisionRecord["payload"],
): DecisionRecord {
  return {
    id: `decision-${createdAt}`,
    workspaceId: "workspace-1",
    runId: "run-1",
    roundId,
    artifactId: null,
    type: "reject-finding",
    rationale: "",
    actor: "user:test",
    createdAt,
    payload,
    checksum: "checksum",
  };
}

describe("run record decisions", () => {
  it("keeps the latest decision per round and finding place", () => {
    const decided = decisionsByRoundPlace([
      decision("2026-12-01T10:00:02Z", "run-1:round:1", {
        action: "finding-decision",
        findingId: "run-1:finding:abcdef0123456789:0:missing-metric",
        decision: "rejected",
      }),
      decision("2026-12-01T10:00:01Z", "run-1:round:1", {
        action: "finding-decision",
        findingId: "run-1:finding:abcdef0123456789:0:missing-metric",
        decision: "accepted",
      }),
      decision("2026-12-01T10:00:03Z", "run-1:round:2", {
        action: "finding-decision",
        findingId: "run-1:finding:9999999999999999:0:missing-metric",
        decision: "deferred",
      }),
    ]);
    expect(decided.get("run-1:round:1|0:missing-metric")).toBe("rejected");
    expect(decided.get("run-1:round:2|0:missing-metric")).toBe("deferred");
  });

  it("skips edits, unknown decisions and decisions without a round", () => {
    const decided = decisionsByRoundPlace([
      decision("2026-12-01T10:00:01Z", "run-1:round:1", { action: "edit-block", blockId: "b1" }),
      decision("2026-12-01T10:00:02Z", "run-1:round:1", {
        action: "finding-decision",
        findingId: "run-1:finding:abcdef0123456789:1:tone",
        decision: "shrugged",
      }),
      decision("2026-12-01T10:00:03Z", null, {
        action: "finding-decision",
        findingId: "run-1:finding:abcdef0123456789:2:tone",
        decision: "accepted",
      }),
    ]);
    expect(decided.size).toBe(0);
  });
});

describe("run record reader", () => {
  const roots: string[] = [];

  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { force: true, recursive: true })));
  });

  async function workspace(): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), "draft-loop-run-record-"));
    roots.push(root);
    await mkdir(join(root, "evidence"), { recursive: true });
    await writeFile(join(root, "job.md"), "Deliver synthetic platform work.\n", "utf8");
    await writeFile(join(root, "evidence", "resume.md"), "Delivered synthetic work.\n", "utf8");
    await createLocalApplicationDriver().initialize(
      { root, jobDescription: "job.md", sources: "evidence", fixtureMode: true },
      { write: () => undefined },
    );
    return root;
  }

  it("reads a run's rounds, findings and prompt versions in the exchanged shape", async () => {
    const root = await workspace();
    const service = createApplicationService(createLocalApplicationDriver());
    const snapshot = await service.start({ root }, { write: () => undefined });
    const record = await service.readRunRecord?.({ root, runId: snapshot.runId });
    expect(() => runRecordSchema.parse(record)).not.toThrow();
    expect(record?.runId).toBe(snapshot.runId);
    expect(record?.rounds.length).toBeGreaterThan(0);
    expect(record?.rounds.map(({ number }) => number)).toEqual(
      [...(record?.rounds ?? [])].map(({ number }) => number).sort((a, b) => a - b),
    );
    expect(record?.promptVersions?.author).not.toBe("");
    expect(record?.promptVersions?.critic).not.toBe("");
    const total = record?.rounds.reduce((sum, round) => sum + round.findings.length, 0) ?? 0;
    expect(total).toBeGreaterThanOrEqual(snapshot.findings.length);
    for (const round of record?.rounds ?? []) {
      for (const finding of round.findings) expect(finding.decision).toBe("pending");
    }
  });

  it("reads nothing for an unknown run, another workspace's run or a workspace without history", async () => {
    const empty = await workspace();
    await expect(readRunRecord({ root: empty, runId: "run-1" })).resolves.toBeUndefined();
    const root = await workspace();
    const service = createApplicationService(createLocalApplicationDriver());
    const snapshot = await service.start({ root }, { write: () => undefined });
    await expect(readRunRecord({ root, runId: "run-does-not-exist" })).resolves.toBeUndefined();
    // A run id is never enough: the other workspace's history does not hold this run.
    await expect(readRunRecord({ root: empty, runId: snapshot.runId })).resolves.toBeUndefined();
  });
});
