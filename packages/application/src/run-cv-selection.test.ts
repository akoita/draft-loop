import type { ContextSnapshot } from "@draft-loop/domain";
import { addBilledUsage, type JsonObject, type ModelResponse } from "@draft-loop/providers";
import { runCvSelectionRecordSchema } from "@draft-loop/schemas/run-record";
import { createMemoryAccomplishmentLedgerStore } from "@draft-loop/storage/accomplishment-ledgers";
import { fixtureAccomplishmentLedger } from "@draft-loop/storage/accomplishment-ledgers-conformance";
import { describe, expect, it } from "vitest";

import {
  buildCanonicalCandidateProfile,
  canonicalCandidateProfileChecksum,
} from "./candidate-profile.js";
import {
  cvSelectionEnabled,
  cvSelectionEventType,
  type RunCvSelectionHookDependencies,
  runCvSelectionHook,
} from "./run-cv-selection.js";
import type { GradeCall } from "./run-requirement-evidence-grade.js";

// Fictional roles, accomplishments and requirements only.
const reference = { profileId: "profile-1", version: 5, checksum: "a".repeat(64) };
const context = {
  candidateProfileReference: reference,
  requirements: [{ id: "r-billing", text: "Event sourcing for billing", priority: "critical" }],
} as unknown as Pick<ContextSnapshot, "requirements" | "candidateProfileReference">;
const facts = [
  { id: "fact-role", subjectId: "employment-1", category: "role" as const, value: "Engineer" },
  { id: "fact-date", subjectId: "employment-1", category: "date" as const, value: "2020 - 2024" },
];
const billed = {
  usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
  cost: { estimatedUsd: 0.002 },
};
/** The list is read twice (#4112). */
const billedTwice = addBilledUsage(
  billed as unknown as ModelResponse<JsonObject>,
  billed as unknown as ModelResponse<JsonObject>,
);
const supports: GradeCall = async () =>
  ({
    output: { rows: [{ id: "a1", supports: ["r1"], partlySupports: [] }] },
    ...billed,
  }) as unknown as ModelResponse<JsonObject>;

async function setup(ledgerProfileVersion?: number) {
  const events: { eventType: string; entityId: string; payload: unknown }[] = [];
  const accomplishmentLedgers = createMemoryAccomplishmentLedgerStore();
  if (ledgerProfileVersion !== undefined) {
    await accomplishmentLedgers.insert("ws", fixtureAccomplishmentLedger(1, ledgerProfileVersion));
  }
  const deps: RunCvSelectionHookDependencies = {
    storage: {
      appendAuditEvent: async (event) => {
        events.push(event);
        return event as never;
      },
      accomplishmentLedgers,
    },
    workspaceId: "ws",
    context,
    loadFacts: async () => facts,
    now: () => "2026-12-06T10:00:00.000Z",
    retry: { delaysMs: [] },
  };
  return { deps, events };
}

describe("run CV selection", () => {
  it("is off unless the setting is on", async () => {
    expect(cvSelectionEnabled({})).toBe(false);
    expect(cvSelectionEnabled({ DRAFT_LOOP_CV_SELECTION: " ON " })).toBe(true);
    const { deps } = await setup(5);
    expect(runCvSelectionHook(deps, false)).toBeUndefined();
  });

  it("selects from the pinned version's ledger once, records it and returns the bill", async () => {
    const { deps, events } = await setup(5);
    const hook = runCvSelectionHook(deps, true);
    let calls = 0;
    const call: GradeCall = async (request) => {
      calls += 1;
      return supports(request);
    };
    expect(await hook?.select("run-1", call)).toEqual(billedTwice);
    expect(await hook?.select("run-1", call)).toBeUndefined();
    expect(calls).toBe(2);
    expect(events).toHaveLength(1);
    expect(events[0]?.eventType).toBe(cvSelectionEventType);
    expect(events[0]?.payload).toMatchObject({
      status: "selected",
      selection: {
        ledger: { id: "ledger-1", version: 1 },
        items: [{ entryId: "a1", tier: "must-include" }],
      },
    });
    expect(hook?.mustInclude("run-1")?.map(({ id }) => id)).toEqual(["a1"]);
    expect(hook?.forAuthor("run-1")?.roles[0]?.entries[0]).toMatchObject({
      id: "a1",
      tier: "must-include",
    });
    expect(hook?.forAuthor("run-2")).toBeUndefined();
  });

  it("selects from a ledger longer than 200 entries", async () => {
    const { deps, events } = await setup();
    const base = fixtureAccomplishmentLedger(1, 5);
    const first = base.entries[0];
    if (first === undefined) throw new Error("The fixture ledger has no entry.");
    const entries = Array.from({ length: 260 }, (_, index) => ({
      ...first,
      id: `a${index + 1}`,
      action: { ...first.action, value: `${first.action.value}, delivery ${index + 1}` },
    }));
    await deps.storage.accomplishmentLedgers?.insert("ws", { ...base, entries });
    await runCvSelectionHook(deps, true)?.select("run-1", supports);
    const payload = events[0]?.payload as { status: string; selection?: { items: unknown[] } };
    expect(payload.status).toBe("selected");
    expect(payload.selection?.items).toHaveLength(260);
  });

  it("says why there is no selection when the ledger is missing or stale", async () => {
    const missing = await setup();
    await runCvSelectionHook(missing.deps, true)?.select("run-1", supports);
    expect(missing.events[0]?.payload).toEqual({ status: "none", reason: "no-ledger" });
    const stale = await setup(4);
    await runCvSelectionHook(stale.deps, true)?.select("run-1", supports);
    expect(stale.events[0]?.payload).toEqual({ status: "none", reason: "stale-ledger" });
  });

  it("selects from an earlier version's list when only the profile was read again (#4062)", async () => {
    const { deps, events } = await setup();
    const quote = "Moved billing to event sourcing as an engineer";
    const source = {
      storeId: "store-1",
      knowledgeBaseId: "kb-1",
      sourceId: "cv",
      versionId: "cv-v1",
      kind: "candidate-provided",
    };
    const lifecycleRevision = {
      knowledgeBaseState: "active",
      knowledgeBaseArchivedAt: null,
      versionId: "cv-v1",
      version: 1,
      createdAt: "2026-12-01T00:00:00.000Z",
      managed: true,
      originBoundAt: "2026-12-01T00:00:00.000Z",
      observation: null,
      retirement: null,
      provenanceFetchedAt: null,
      directory: null,
    };
    const version = (number: number, factId: string, subjectId: string) => {
      const profile = buildCanonicalCandidateProfile({
        schemaVersion: 1,
        id: "profile-1",
        version: number,
        parentVersion: number - 1,
        status: "reviewed",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-02T00:00:00.000Z",
        reviewedAt: "2026-12-02T00:00:00.000Z",
        candidateKnowledgeSelection: {
          capturedAt: "2026-12-01T00:00:00.000Z",
          entries: [
            {
              storeId: "store-1",
              knowledgeBaseId: "kb-1",
              sources: [{ sourceId: "cv", versionId: "cv-v1", lifecycleRevision }],
            },
          ],
        },
        facts: [
          {
            id: factId,
            subjectId,
            category: "role",
            field: "role",
            value: "Engineer",
            provenance: [{ ...source, quote }],
          },
        ],
        issues: [],
      });
      return { workspaceId: "ws", checksum: canonicalCandidateProfileChecksum(profile), profile };
    };
    const versions = [version(4, "fact-role", "employment-1"), version(5, "fact-again", "job-9")];
    const [earlier, pinned] = versions;
    const ledger = fixtureAccomplishmentLedger(1, 4);
    const accomplishmentLedgers = createMemoryAccomplishmentLedgerStore();
    await accomplishmentLedgers.insert("ws", {
      ...ledger,
      profile: { ...ledger.profile, checksum: earlier?.checksum ?? "" },
    });
    const pinnedContext = {
      ...context,
      candidateProfileReference: { ...reference, checksum: pinned?.checksum ?? "" },
    } as unknown as typeof context;
    const storage = {
      ...deps.storage,
      accomplishmentLedgers,
      getCanonicalCandidateProfile: async (_workspace: string, _id: string, number: number) =>
        versions.find(({ profile }) => profile.version === number),
    } as unknown as RunCvSelectionHookDependencies["storage"];
    await runCvSelectionHook({ ...deps, storage, context: pinnedContext }, true)?.select(
      "run-1",
      supports,
    );

    expect(events[0]?.payload).toMatchObject({
      status: "selected",
      selection: { ledger: { id: "ledger-1", version: 2 }, items: [{ entryId: "a1" }] },
    });

    // A file replaced since: the list may rest on words the run no longer has.
    const read = pinned?.profile.candidateKnowledgeSelection;
    const candidateKnowledgeSelection = {
      ...read,
      entries: read?.entries.map((entry) => ({
        ...entry,
        sources: entry.sources.map((file) => ({ ...file, versionId: "cv-v2" })),
      })),
    };
    await runCvSelectionHook(
      {
        ...deps,
        storage,
        context: { ...pinnedContext, candidateKnowledgeSelection } as unknown as typeof context,
      },
      true,
    )?.select("run-2", supports);
    expect(events[1]?.payload).toMatchObject({ status: "none", reason: "stale-ledger" });
  });

  it("records a failure without failing the run", async () => {
    const { deps, events } = await setup(5);
    const hook = runCvSelectionHook(
      {
        ...deps,
        loadFacts: async () => {
          throw new Error("profile changed");
        },
      },
      true,
    );
    expect(await hook?.select("run-1", supports)).toBeUndefined();
    expect(events[0]?.payload).toEqual({
      status: "none",
      reason: "failed",
      failure: { step: "reading", error: "Error" },
    });
  });

  it("keeps the bill of the grading when the choice after it fails (#4032)", async () => {
    const { deps, events } = await setup(5);
    // A creation time the record refuses makes the choice fail once the grading is paid for.
    const hook = runCvSelectionHook({ ...deps, now: () => "not a time" }, true);
    expect(await hook?.select("run-1", supports)).toEqual(billedTwice);
    expect(events[0]?.payload).toEqual({
      status: "none",
      reason: "failed",
      failure: { step: "choosing", error: "ZodError" },
    });
    expect(runCvSelectionRecordSchema.safeParse(events[0]?.payload).success).toBe(true);
  });

  it("tries a refused read again and still selects (#3810)", async () => {
    const { deps, events } = await setup(5);
    let reads = 0;
    const waits: number[] = [];
    const hook = runCvSelectionHook(
      {
        ...deps,
        loadFacts: async () => {
          reads += 1;
          if (reads < 3) throw new Error("connection refused");
          return facts;
        },
        retry: { delaysMs: [10, 20, 30], sleep: async (ms) => void waits.push(ms) },
      },
      true,
    );
    expect(await hook?.select("run-1", supports)).toEqual(billedTwice);
    expect(waits).toEqual([10, 20]);
    expect(events[0]?.payload).toMatchObject({ status: "selected" });
  });

  it("tries a refused record again without grading twice (#3810)", async () => {
    const { deps, events } = await setup(5);
    let writes = 0;
    let grades = 0;
    const hook = runCvSelectionHook(
      {
        ...deps,
        storage: {
          ...deps.storage,
          appendAuditEvent: async (event) => {
            writes += 1;
            if (writes === 1) throw new Error("connection refused");
            return deps.storage.appendAuditEvent(event);
          },
        },
        retry: { delaysMs: [1], sleep: async () => undefined },
      },
      true,
    );
    const graded: GradeCall = async (...args) => {
      grades += 1;
      return supports(...args);
    };
    await hook?.select("run-1", graded);
    expect(grades).toBe(2);
    expect(events).toHaveLength(1);
  });
});
