import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runRecordSchema } from "@draft-loop/schemas/run-record";
import type { DecisionRecord } from "@draft-loop/storage";
import { afterEach, describe, expect, it } from "vitest";
import { createTestApplicationDriver } from "./embedded-test-support.js";
import { createApplicationService } from "./index.js";
import { readWorkspace } from "./local.js";
import { storageFactory } from "./local-storage-factory.js";
import { cvSelectionEventType } from "./run-cv-selection.js";
import { readRunCvSelection } from "./run-cv-selection-read.js";
import {
  decisionsByRoundPlace,
  readRunRecord,
  recordRoundState,
  writerCalls,
} from "./run-record-read.js";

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

describe("run record round state", () => {
  const run = { round: 2, state: "awaiting-approval" };

  it("reports the run's state for its current round, whatever its row was saved as", () => {
    expect(recordRoundState({ number: 2, state: "provider-error" }, run, 2)).toBe(
      "awaiting-approval",
    );
  });

  it("names a later round whose version the review set aside", () => {
    const kept = { round: 1, state: "approved" };
    expect(recordRoundState({ number: 2, state: "awaiting-approval" }, kept, 2)).toBe(
      "passed-over",
    );
    expect(recordRoundState({ number: 1, state: "drafting" }, kept, 2)).toBe("approved");
  });

  it("reports a round that a later one followed as revised", () => {
    expect(recordRoundState({ number: 1, state: "drafting" }, run, 2)).toBe("revised");
  });

  it("keeps the saved state of the last saved round while the next has no row yet", () => {
    expect(
      recordRoundState({ number: 1, state: "awaiting-approval" }, { ...run, state: "revising" }, 1),
    ).toBe("awaiting-approval");
  });
});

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

describe("run record writer calls", () => {
  it("keeps author and revision calls in order with their sizes and drops critic calls", () => {
    const base = { runId: "run-1", contextSnapshotId: "context-1", provider: "fake" };
    const calls = writerCalls([
      {
        ...base,
        id: "e1",
        round: 1,
        step: "author",
        status: "failed",
        attempt: 1,
        diagnosticCounts: [
          { code: "required_section_evidence_omitted", count: 1 },
          { code: "proposed_blocks", count: 24 },
        ],
      },
      {
        ...base,
        id: "e2",
        round: 1,
        step: "author",
        status: "completed",
        draftSizes: {
          proposedSections: 3,
          proposedBlocks: 4,
          keptSections: 3,
          keptBlocks: 4,
          removedBlocks: 0,
          shortenedBlocks: 0,
          omittedRequiredSections: 0,
          revisedRejectedProposal: true,
        },
      },
      { ...base, id: "e3", round: 1, step: "critic", status: "completed" },
      { ...base, id: "e4", round: 2, step: "revision", status: "completed", revisionMode: "patch" },
    ] as unknown as Parameters<typeof writerCalls>[0]);
    expect(calls.map(({ round, step, status }) => `${round}:${step}:${status}`)).toEqual([
      "1:author:failed",
      "1:author:completed",
      "2:revision:completed",
    ]);
    expect(calls[0]?.diagnosticCounts).toHaveLength(2);
    expect(calls[1]?.draftSizes?.revisedRejectedProposal).toBe(true);
    expect(calls[2]?.revisionMode).toBe("patch");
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
    await createTestApplicationDriver().initialize(
      { root, jobDescription: "job.md", sources: "evidence", fixtureMode: true },
      { write: () => undefined },
    );
    return root;
  }

  it("reads a run's rounds, findings and prompt versions in the exchanged shape", async () => {
    const root = await workspace();
    const service = createApplicationService(createTestApplicationDriver());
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
    expect(record?.writerCalls[0]?.step).toBe("author");
    const total = record?.rounds.reduce((sum, round) => sum + round.findings.length, 0) ?? 0;
    expect(total).toBeGreaterThanOrEqual(snapshot.findings.length);
    for (const round of record?.rounds ?? []) {
      for (const finding of round.findings) expect(finding.decision).toBe("pending");
    }
  });

  it("reads the run's latest CV selection record, and none when it has none (#3544)", async () => {
    const root = await workspace();
    const service = createApplicationService(createTestApplicationDriver());
    const snapshot = await service.start({ root }, { write: () => undefined });
    const before = await service.readRunRecord?.({ root, runId: snapshot.runId });
    expect(before?.cvSelection).toBeUndefined();
    const config = await readWorkspace(root);
    const storage = await storageFactory().open(root);
    try {
      await storage.appendAuditEvent({
        id: `cv-selection:${snapshot.runId}:1`,
        workspaceId: config.id,
        eventType: cvSelectionEventType,
        entityType: "run",
        entityId: snapshot.runId,
        payload: { status: "none", reason: "no-ledger" },
        createdAt: new Date().toISOString(),
      });
    } finally {
      await storage.close();
    }
    const record = await service.readRunRecord?.({ root, runId: snapshot.runId });
    expect(() => runRecordSchema.parse(record)).not.toThrow();
    expect(record?.cvSelection).toEqual({ status: "none", reason: "no-ledger" });
  });

  it("reads a run's selection for Run details with role labels (#3546)", async () => {
    const root = await workspace();
    const service = createApplicationService(createTestApplicationDriver());
    const snapshot = await service.start({ root }, { write: () => undefined });
    await expect(service.readRunCvSelection?.({ root, runId: snapshot.runId })).resolves.toBe(
      undefined,
    );
    const config = await readWorkspace(root);
    const storage = await storageFactory().open(root);
    try {
      await storage.appendAuditEvent({
        id: `cv-selection:${snapshot.runId}:1`,
        workspaceId: config.id,
        eventType: cvSelectionEventType,
        entityType: "run",
        entityId: snapshot.runId,
        payload: {
          status: "selected",
          selection: {
            schemaVersion: 1,
            createdAt: "2026-12-06T10:00:00.000Z",
            ledger: { id: "ledger-1", version: 1 },
            roles: [
              { subjectId: "s1", role: "Engineer", employer: "Fictional Co", undated: false },
            ],
            items: [
              {
                entryId: "e1",
                subjectId: "s1",
                tier: "must-include",
                answers: [{ requirementId: "r1", support: "supports" }],
                reason: "Supports a critical or high requirement.",
              },
            ],
            unansweredRequirementIds: [],
          },
        },
        createdAt: new Date().toISOString(),
      });
    } finally {
      await storage.close();
    }
    // A workspace without a ledger store still shows the selection, without the entry's words.
    await expect(readRunCvSelection({ root, runId: snapshot.runId })).resolves.toEqual({
      status: "selected",
      items: [
        {
          entryId: "e1",
          tier: "must-include",
          action: "",
          role: "Engineer, Fictional Co",
          supports: ["r1"],
          partlySupports: [],
          reason: "Supports a critical or high requirement.",
        },
      ],
      unansweredRequirementIds: [],
    });
  });

  it("reads nothing for an unknown run, another workspace's run or a workspace without history", async () => {
    const empty = await workspace();
    await expect(readRunRecord({ root: empty, runId: "run-1" })).resolves.toBeUndefined();
    const root = await workspace();
    const service = createApplicationService(createTestApplicationDriver());
    const snapshot = await service.start({ root }, { write: () => undefined });
    await expect(readRunRecord({ root, runId: "run-does-not-exist" })).resolves.toBeUndefined();
    // A run id is never enough: the other workspace's history does not hold this run.
    await expect(readRunRecord({ root: empty, runId: snapshot.runId })).resolves.toBeUndefined();
  });
});
