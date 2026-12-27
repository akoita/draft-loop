import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CANDIDATE_EDIT_VERSION_SUFFIX } from "@draft-loop/orchestrator";
import type { DecisionRecord } from "@draft-loop/storage";
import { describe, expect, it } from "vitest";
import { createTestApplicationDriver } from "./embedded-test-support.js";
import { recordedReviewAdditions, recordedReviewEdits } from "./recorded-review-choices.js";
import { readRunReview } from "./run-review.js";

const silent = { write: () => undefined };

function editRecord(
  artifactId: string,
  blockId: string,
  replacementText: string,
  createdAt: string,
): DecisionRecord {
  return {
    id: `decision-${createdAt}`,
    workspaceId: "workspace-1",
    runId: "run-1",
    roundId: "run-1:round:1",
    artifactId,
    type: "edit",
    rationale: "Candidate edited an artifact block in the desktop review.",
    actor: "user:desktop",
    createdAt,
    payload: { action: "edit-block", blockId, replacementText },
    checksum: "a".repeat(64),
  };
}

describe("recorded review edits", () => {
  it("takes the latest edit per block of the artifact under review only", () => {
    const records = [
      editRecord("artifact-2", "block-1", "Second wording.", "2026-10-28T10:00:02.000Z"),
      editRecord("artifact-2", "block-1", "First wording.", "2026-10-28T10:00:01.000Z"),
      editRecord("artifact-1", "block-2", "From an earlier version.", "2026-10-28T09:00:00.000Z"),
    ];

    expect(recordedReviewEdits(records, "artifact-2")).toEqual([
      { blockId: "block-1", text: "Second wording." },
    ]);
  });
});

function additionRecord(
  artifactId: string,
  additionId: string,
  text: string,
  createdAt: string,
): DecisionRecord {
  return {
    ...editRecord(artifactId, "unused", "unused", createdAt),
    payload: {
      action: "add-block",
      additionId,
      afterBlockId: "block-1",
      text,
      evidence: [{ sourcePath: "resume.md", excerpt: "Ran the design review." }],
    },
  };
}

describe("recorded review additions", () => {
  it("takes the latest text per addition of the artifact under review, and drops one taken back", () => {
    const records = [
      additionRecord("artifact-2", "a1", "First.", "2026-10-28T10:00:01.000Z"),
      additionRecord("artifact-2", "a2", "Second.", "2026-10-28T10:00:02.000Z"),
      additionRecord("artifact-2", "a1", "First, reworded.", "2026-10-28T10:00:03.000Z"),
      additionRecord("artifact-2", "a2", " ", "2026-10-28T10:00:04.000Z"),
      additionRecord("artifact-1", "a3", "Earlier version.", "2026-10-28T09:00:00.000Z"),
      {
        ...additionRecord("artifact-2", "a4", "No evidence list.", "2026-10-28T10:00:05.000Z"),
        payload: { action: "add-block", additionId: "a4", afterBlockId: "block-1", text: "x" },
      },
    ];

    expect(recordedReviewAdditions(records, "artifact-2")).toEqual([
      {
        additionId: "a1",
        afterBlockId: "block-1",
        text: "First, reworded.",
        evidence: [{ sourcePath: "resume.md", excerpt: "Ran the design review." }],
      },
    ]);
  });
});

describe("approval with review edits", () => {
  it("shows a recorded added line in the review and approves the version carrying it", async () => {
    const root = await mkdtemp(join(tmpdir(), "draft-loop-approval-additions-"));
    try {
      await mkdir(join(root, "evidence"));
      await writeFile(join(root, "job.md"), "TypeScript engineer");
      await writeFile(join(root, "evidence", "resume.md"), "Built TypeScript tools.");
      const driver = createTestApplicationDriver();
      await driver.initialize(
        { root, jobDescription: "job.md", sources: "evidence", fixtureMode: true, maxRounds: 3 },
        silent,
      );
      const started = await driver.start({ root, allowProviderData: false }, silent);
      const anchor = started.artifact?.sections[0]?.blocks[0];
      if (anchor === undefined) throw new Error("The fixture run has no draft.");
      const addition = {
        root,
        runId: started.runId,
        kind: "addition" as const,
        targetId: "a1",
        afterBlockId: anchor.id,
        evidence: [{ sourcePath: "resume.md", excerpt: "Built TypeScript tools." }],
        source: { profileId: "profile-1", entryId: "entry-1" },
      };

      await expect(
        driver.recordReviewDecision({ ...addition, afterBlockId: "missing", text: "x" }),
      ).rejects.toThrow();
      await driver.recordReviewDecision({ ...addition, text: "Built TypeScript tools." });

      const review = await readRunReview({ root, runId: started.runId });
      expect(review?.draft?.sections[0]?.blocks.slice(0, 2)).toMatchObject([
        { id: anchor.id },
        {
          id: "candidate-added-a1",
          type: "bullet",
          text: "Built TypeScript tools.",
          added: {
            additionId: "a1",
            afterBlockId: anchor.id,
            profileId: "profile-1",
            entryId: "entry-1",
          },
        },
      ]);

      const approved = await driver.lifecycle(
        {
          root,
          runId: started.runId,
          action: "approve",
          readinessOverrideRationale: "Synthetic fixture draft.",
        },
        silent,
      );
      expect(approved.state).toBe("approved");
      expect(approved.artifact?.sections[0]?.blocks[1]).toMatchObject({
        id: "candidate-added-a1",
        text: "Built TypeScript tools.",
      });
      const after = await readRunReview({ root, runId: started.runId });
      expect(after?.draft?.sections[0]?.blocks[1]?.added).toEqual({ additionId: "a1" });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("approves the version carrying the candidate's edit", async () => {
    const root = await mkdtemp(join(tmpdir(), "draft-loop-approval-edits-"));
    try {
      await mkdir(join(root, "evidence"));
      await writeFile(join(root, "job.md"), "TypeScript engineer");
      await writeFile(join(root, "evidence", "resume.md"), "Built TypeScript tools.");
      const driver = createTestApplicationDriver();
      await driver.initialize(
        { root, jobDescription: "job.md", sources: "evidence", fixtureMode: true, maxRounds: 3 },
        silent,
      );
      const started = await driver.start({ root, allowProviderData: false }, silent);
      expect(started.state).toBe("awaiting-approval");
      const reviewed = started.artifact;
      const block = reviewed?.sections[0]?.blocks[0];
      if (reviewed === null || reviewed === undefined || block === undefined)
        throw new Error("The fixture run has no draft.");
      const replacementText = `${block.text} Edited by the candidate.`;

      await driver.recordReviewDecision({
        root,
        runId: started.runId,
        kind: "edit",
        targetId: block.id,
        replacementText,
      });
      const approved = await driver.lifecycle(
        {
          root,
          runId: started.runId,
          action: "approve",
          readinessOverrideRationale: "Synthetic fixture draft.",
        },
        silent,
      );

      expect(approved.state).toBe("approved");
      expect(approved.artifact).toMatchObject({
        id: `${reviewed.id}${CANDIDATE_EDIT_VERSION_SUFFIX}`,
        version: reviewed.version + 1,
        parentVersionId: reviewed.id,
      });
      expect(approved.artifact?.sections[0]?.blocks[0]?.text).toBe(replacementText);
      expect(approved.approvedArtifact?.id).toBe(approved.artifact?.id);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
