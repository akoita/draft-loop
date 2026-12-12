import { randomUUID } from "node:crypto";
import type { ContextSnapshot } from "@draft-loop/domain";
import type { CrossEncoder, TextEmbedder } from "@draft-loop/embeddings";
import type { JsonObject, ModelResponse } from "@draft-loop/providers";
import type { CvSelectionAbsence, RunCvSelectionRecord } from "@draft-loop/schemas/run-record";
import type {
  AuditTrailStoragePort,
  CanonicalCandidateProfileStoragePort,
} from "@draft-loop/storage";
import type { AccomplishmentLedgerStore } from "@draft-loop/storage/accomplishment-ledgers";
import type { PlanSelectionSource } from "./application-plan-selection-input.js";

import type {
  AuthorCvSelection,
  LedgerOmissionEntry,
  MustIncludeEntry,
} from "./cv-selection-author-input.js";
import { computeCvSelection } from "./cv-selection-compute.js";
import type { RequirementEvidenceMapUnavailableReason } from "./requirement-evidence-map.js";
import {
  type CvSelectionInputs,
  type CvSelectionRestore,
  cvSelectionInputs,
  cvSelectionRestoreEventType,
  restoreCvSelection,
} from "./run-cv-selection-restore.js";
import { loadPinnedProfile } from "./run-profile-fact-retrieval.js";
import type { GradeCall } from "./run-requirement-evidence-grade.js";

/*
 * The run's CV selection step (#3543): when the run pins a reviewed profile version that has a
 * ledger, the plan step selects from it first, with one grading call on the critic model, and
 * appends a `run.cv-selection` event. Without a ledger the event says why and the run goes on as
 * before. A failure is recorded and never fails the run; an abort is rethrown. Off unless the
 * DRAFT_LOOP_CV_SELECTION setting is `on` (the kill switch), until the paid measure decides.
 */

export const cvSelectionSetting = "DRAFT_LOOP_CV_SELECTION";
export const cvSelectionEventType = "run.cv-selection";

export type { CvSelectionAbsence, RunCvSelectionRecord };

export function cvSelectionEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env[cvSelectionSetting]?.trim().toLowerCase() === "on";
}

export type CvSelectionBill = Pick<ModelResponse<JsonObject>, "usage" | "cost">;

export interface RunCvSelectionHook {
  /** Selects once per run and records it; returns the grading call's bill, if one was made. */
  readonly select: (
    runId: string,
    call: GradeCall,
    signal?: AbortSignal,
  ) => Promise<CvSelectionBill | undefined>;
  /**
   * Reads back the selection the run recorded, once per run, when this process has none (#3786):
   * a worker that resumes a run after planning calls it before the accessors below. Never grades.
   */
  readonly restore: (runId: string) => Promise<CvSelectionRestore["status"] | "in-memory">;
  /**
   * The writer's view of the run's selection (#3570); undefined before the selection, without
   * one, or after a restart until `restore` ran.
   */
  readonly forAuthor: (runId: string) => AuthorCvSelection | undefined;
  /** The must-include entries of that selection, for the presence check (#3572). */
  readonly mustInclude: (runId: string) => readonly MustIncludeEntry[] | undefined;
  /** Every kept entry of that selection, for the thin-draft comparison (#3573). */
  readonly kept: (runId: string) => readonly MustIncludeEntry[] | undefined;
  /** The ledger's entries the CV may use, for omission identity (#3581). */
  readonly ledgerEntries: (runId: string) => readonly LedgerOmissionEntry[] | undefined;
  /** The selection and its entries, for the plan's own view of it (#3792). */
  readonly forPlan?: (runId: string) => PlanSelectionSource | undefined;
}

export interface RunCvSelectionHookDependencies {
  readonly storage: Pick<AuditTrailStoragePort, "appendAuditEvent"> &
    Partial<Pick<AuditTrailStoragePort, "auditEvents">> &
    Partial<Pick<CanonicalCandidateProfileStoragePort, "getCanonicalCandidateProfile">> & {
      readonly accomplishmentLedgers?: AccomplishmentLedgerStore;
    };
  readonly workspaceId: string;
  readonly context: Pick<ContextSnapshot, "requirements" | "candidateProfileReference">;
  readonly openEmbedder?: () => Promise<
    | { readonly embedder: TextEmbedder }
    | { readonly unavailableReason: RequirementEvidenceMapUnavailableReason }
  >;
  readonly openEncoder?: () => Promise<CrossEncoder | undefined>;
  /** The pinned profile's facts; defaults to the verified read of the pinned version. */
  readonly loadFacts?: () => Promise<Parameters<typeof computeCvSelection>[0]["facts"]>;
  readonly now?: () => string;
}

function isAbort(error: unknown, signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true || (error instanceof Error && error.name === "AbortError");
}

async function selectForRun(
  deps: RunCvSelectionHookDependencies,
  call: GradeCall,
  signal: AbortSignal | undefined,
): Promise<{
  readonly record: RunCvSelectionRecord;
  readonly bill?: CvSelectionBill;
  readonly inputs?: CvSelectionInputs;
}> {
  const none = (reason: CvSelectionAbsence) => ({ record: { status: "none" as const, reason } });
  const reference = deps.context.candidateProfileReference;
  if (reference === undefined) return none("no-profile");
  const requirements = deps.context.requirements ?? [];
  if (requirements.length === 0) return none("no-requirements");
  const store = deps.storage.accomplishmentLedgers;
  if (store === undefined) return none("storage-unavailable");
  const ledger = await store.forProfileVersion(
    deps.workspaceId,
    reference.profileId,
    reference.version,
  );
  if (ledger === undefined) {
    const newest = await store.newestForProfile(deps.workspaceId, reference.profileId);
    return none(newest === undefined ? "no-ledger" : "stale-ledger");
  }
  const facts = await (
    deps.loadFacts ??
    (async () => (await loadPinnedProfile(deps.storage, deps.workspaceId, reference)).facts)
  )();
  const opened = (await deps.openEmbedder?.().catch(() => undefined)) ?? {
    unavailableReason: "no-model" as const,
  };
  const encoder = await deps.openEncoder?.().catch(() => undefined);
  const computed = await computeCvSelection({
    ledger,
    requirements: requirements.map(({ id, text, priority }) => ({ id, text, priority })),
    facts,
    call,
    createdAt: (deps.now ?? (() => new Date().toISOString()))(),
    ...opened,
    ...(encoder === undefined ? {} : { encoder }),
    ...(signal === undefined ? {} : { signal }),
  });
  return {
    record: { status: "selected", selection: computed.selection },
    ...(computed.billed === undefined ? {} : { bill: computed.billed }),
    inputs: cvSelectionInputs(computed.selection, ledger.entries),
  };
}

/** The run's selection step when the setting is on; otherwise undefined. */
export function runCvSelectionHook(
  deps: RunCvSelectionHookDependencies,
  enabled: boolean = cvSelectionEnabled(),
): RunCvSelectionHook | undefined {
  if (!enabled) return undefined;
  const done = new Map<string, Promise<CvSelectionBill | undefined>>();
  const inputs = new Map<string, CvSelectionInputs>();
  const restored = new Map<string, Promise<CvSelectionRestore["status"] | "in-memory">>();
  const readBack = async (runId: string): Promise<CvSelectionRestore> => {
    const auditEvents = deps.storage.auditEvents;
    const ledgers = deps.storage.accomplishmentLedgers;
    if (auditEvents === undefined || ledgers === undefined) return { status: "none" };
    const outcome: CvSelectionRestore = await restoreCvSelection(
      { workspaceId: deps.workspaceId, context: deps.context, auditEvents, ledgers },
      runId,
    ).catch((): CvSelectionRestore => ({ status: "degraded", reason: "unreadable-record" }));
    if (outcome.status === "degraded") {
      // Content-free: the reason code only, so a degraded resume is visible in the run's history.
      await deps.storage
        .appendAuditEvent({
          id: `cv-selection-restore:${runId}:${randomUUID()}`,
          workspaceId: deps.workspaceId,
          eventType: cvSelectionRestoreEventType,
          entityType: "run",
          entityId: runId,
          payload: { status: "degraded", reason: outcome.reason },
          createdAt: new Date().toISOString(),
        })
        .catch(() => undefined);
    }
    if (outcome.status !== "none" && outcome.inputs !== undefined) {
      inputs.set(runId, outcome.inputs);
    }
    return outcome;
  };
  const restore = (runId: string) => {
    if (inputs.has(runId)) return Promise.resolve("in-memory" as const);
    const pending = restored.get(runId);
    if (pending !== undefined) return pending;
    const started = readBack(runId).then(({ status }) => status);
    restored.set(runId, started);
    return started;
  };
  const run = async (runId: string, call: GradeCall, signal?: AbortSignal) => {
    // A resumed plan step reads back the selection it already made instead of grading again.
    const recorded = await restore(runId);
    if (recorded !== "none") return undefined;
    let outcome: Awaited<ReturnType<typeof selectForRun>>;
    try {
      outcome = await selectForRun(deps, call, signal);
    } catch (error) {
      if (isAbort(error, signal)) throw error;
      outcome = { record: { status: "none", reason: "failed" } };
    }
    try {
      await deps.storage.appendAuditEvent({
        id: `cv-selection:${runId}:${randomUUID()}`,
        workspaceId: deps.workspaceId,
        eventType: cvSelectionEventType,
        entityType: "run",
        entityId: runId,
        payload: JSON.parse(JSON.stringify(outcome.record)),
        createdAt: new Date().toISOString(),
      });
    } catch {
      // The selection is guidance for now: a lost record never fails the run.
    }
    if (outcome.inputs !== undefined) inputs.set(runId, outcome.inputs);
    return outcome.bill;
  };
  return {
    restore,
    forAuthor: (runId) => inputs.get(runId)?.author,
    mustInclude: (runId) => inputs.get(runId)?.mustInclude,
    kept: (runId) => inputs.get(runId)?.kept,
    ledgerEntries: (runId) => inputs.get(runId)?.ledgerEntries,
    forPlan: (runId) => inputs.get(runId)?.plan,
    select: (runId, call, signal) => {
      const pending = done.get(runId);
      if (pending !== undefined) return pending.then(() => undefined);
      const started = run(runId, call, signal);
      // An abort is retried by the resumed run, so it is not remembered.
      done.set(
        runId,
        started.catch(() => {
          done.delete(runId);
          return undefined;
        }),
      );
      return started;
    },
  };
}
