import type { RunReview } from "@draft-loop/application";
import type { RunSnapshot } from "@draft-loop/orchestrator";
import { createMemoryAccomplishmentLedgerStore } from "@draft-loop/storage/accomplishment-ledgers";
import { fixtureAccomplishmentLedger } from "@draft-loop/storage/accomplishment-ledgers-conformance";
import Fastify, { type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type ReviewAdditionRoutesOptions,
  registerReviewAdditionRoutes,
} from "./review-addition-routes.js";

const url = "/v1/workspaces/owner/runs/run-1/additions/a1";
const storeId = "workspace-0001";
const at = "2026-10-22T10:00:00.000Z";

const block = {
  id: "block-1",
  type: "bullet",
  text: "Built services.",
  edited: false,
  claimIds: [],
};
const added = {
  id: "candidate-added-a1",
  type: "bullet",
  text: "Ran the design review.",
  edited: false,
  claimIds: [],
  added: { additionId: "a1", afterBlockId: "block-1" },
};

/** A synthetic review of a fictional candidate's draft. */
function review(blocks: readonly unknown[]): RunReview {
  return {
    snapshot: {
      schemaVersion: 1,
      runId: "run-1",
      workspaceId: "workspace-1",
      contextSnapshotId: "context-1",
      state: "awaiting-approval",
      round: 1,
      currentStep: null,
      artifact: { id: "artifact-1" },
      findings: [],
      totalCostUsd: 0,
      executionHistory: [],
      approval: "pending",
      startedAt: at,
      updatedAt: at,
      lastError: null,
    } as unknown as RunSnapshot,
    draft: {
      id: "artifact-1",
      version: 1,
      createdAt: at,
      sections: [{ id: "experience", title: "Experience", kind: "experience", blocks }],
      claims: [],
    },
    findings: [],
    independentReview: null,
    readiness: null,
    approvalCheck: null,
    candidateDirection: null,
  } as unknown as RunReview;
}

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function api(entryReview?: { wrong: boolean; usage?: "never-say" }) {
  const store = createMemoryAccomplishmentLedgerStore();
  const base = fixtureAccomplishmentLedger(1, 1);
  const [only] = base.entries;
  if (only === undefined) throw new Error("fixture needs an entry");
  const entry =
    entryReview === undefined ? only : { ...only, review: { ...entryReview, reviewedAt: at } };
  await store.insert(storeId, { ...base, entries: [entry] });
  const recordReviewDecision = vi.fn(async () => undefined);
  const readRunReview = vi.fn(async () => review([block, added]));
  const getCanonicalCandidateProfile = vi.fn(async () => ({ profile: { facts: [] } }));
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerReviewAdditionRoutes(app, {
    service: {
      readWorkspace: async () => ({ id: storeId }),
      recordReviewDecision,
      readRunReview,
      getCanonicalCandidateProfile,
    },
    workspaceRoot: (workspaceId: string) => workspaceId,
    ledgers: { store },
  } as unknown as ReviewAdditionRoutesOptions);
  return {
    entry,
    profile: base.profile,
    profileId: base.profile.id,
    recordReviewDecision,
    readRunReview,
    getCanonicalCandidateProfile,
  };
}

describe("review addition routes", () => {
  it("records the line with the evidence read from the entry, and answers the review", async () => {
    const { entry, profile, profileId, recordReviewDecision, getCanonicalCandidateProfile } =
      await api();
    const response = await app?.inject({
      method: "PUT",
      url,
      payload: {
        profileId,
        entryId: entry.id,
        afterBlockId: "block-1",
        text: " Ran the design review. ",
      },
    });

    expect(response?.statusCode).toBe(200);
    expect(response?.json().draft.sections[0].blocks[1]).toEqual(added);
    expect(recordReviewDecision).toHaveBeenCalledTimes(1);
    const [command] = recordReviewDecision.mock.calls[0] as unknown as [Record<string, unknown>];
    expect(command).toMatchObject({
      root: "owner",
      runId: "run-1",
      kind: "addition",
      targetId: "a1",
      afterBlockId: "block-1",
      text: "Ran the design review.",
      source: { profileId, entryId: entry.id },
    });
    expect(Array.isArray(command.evidence)).toBe(true);
    expect(getCanonicalCandidateProfile).toHaveBeenCalledWith({
      root: "owner",
      profileId: profile.id,
      version: profile.version,
    });
  });

  it("refuses evidence from the client, an unknown entry and an entry kept out of CVs", async () => {
    const { entry, profileId, recordReviewDecision } = await api();
    const payload = { profileId, entryId: entry.id, afterBlockId: "block-1", text: "A line." };
    const withEvidence = await app?.inject({
      method: "PUT",
      url,
      payload: { ...payload, evidence: [{ sourcePath: "x", excerpt: "y" }] },
    });
    // The strict body refuses it; the full API maps that refusal to 400.
    expect(withEvidence?.statusCode).not.toBe(200);
    const unknown = await app?.inject({
      method: "PUT",
      url,
      payload: { ...payload, entryId: "missing" },
    });
    expect(unknown?.statusCode).toBe(404);
    const otherProfile = await app?.inject({
      method: "PUT",
      url,
      payload: { ...payload, profileId: "another-profile" },
    });
    expect(otherProfile?.statusCode).toBe(404);
    expect(recordReviewDecision).not.toHaveBeenCalled();
    await app?.close();

    for (const entryReview of [{ wrong: true }, { wrong: false, usage: "never-say" as const }]) {
      const blocked = await api(entryReview);
      const refused = await app?.inject({
        method: "PUT",
        url,
        payload: { ...payload, profileId: blocked.profileId, entryId: blocked.entry.id },
      });
      expect([refused?.statusCode, refused?.json().error.code]).toEqual([409, "entry_not_usable"]);
      expect(blocked.recordReviewDecision).not.toHaveBeenCalled();
      await app?.close();
    }
  });

  it("takes an added line back, and answers 404 for one the draft does not have", async () => {
    const { recordReviewDecision } = await api();
    const removed = await app?.inject({ method: "DELETE", url });
    expect(removed?.statusCode).toBe(200);
    expect(recordReviewDecision).toHaveBeenCalledWith({
      root: "owner",
      runId: "run-1",
      kind: "addition",
      targetId: "a1",
      afterBlockId: "block-1",
      text: "",
      evidence: [],
    });
    const missing = await app?.inject({
      method: "DELETE",
      url: "/v1/workspaces/owner/runs/run-1/additions/a2",
    });
    expect(missing?.statusCode).toBe(404);
  });
});
