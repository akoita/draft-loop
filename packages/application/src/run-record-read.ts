import { resolve } from "node:path";

import type { ContextSnapshot } from "@draft-loop/domain";
import { createStorageRunStore, type ExecutionRecord } from "@draft-loop/orchestrator";
import { contextSnapshotSchema } from "@draft-loop/schemas";
import {
  type RunRecord,
  type RunRecordFinding,
  type RunRecordWriterCall,
  runCvSelectionRecordSchema,
} from "@draft-loop/schemas/run-record";
import type { DecisionRecord, FindingRecord } from "@draft-loop/storage";

import { readWorkspace } from "./local.js";
import { storageFactory } from "./local-storage-factory.js";
import {
  applicationPlanEventType,
  parseRunApplicationPlanPayload,
} from "./run-application-plan.js";
import { cvSelectionEventType } from "./run-cv-selection.js";
import { runInputFingerprint } from "./run-input-fingerprint.js";

export interface RunRecordCommand {
  readonly root: string;
  readonly runId: string;
}

const decisions: ReadonlySet<string> = new Set(["accepted", "rejected", "deferred", "overridden"]);

/** A finding's place in its round: both id forms end with its index and its code. */
function findingPlace(id: string): string | undefined {
  return /:(\d+:[^:]+)$/u.exec(id)?.[1];
}

/**
 * The person's latest decision per finding, keyed by round and the finding's place in it. A
 * decision names its finding by the reviewed draft, a saved finding by its round; both carry the
 * finding's index and code, and the decision record carries the round.
 */
export function decisionsByRoundPlace(
  records: readonly DecisionRecord[],
): ReadonlyMap<string, RunRecordFinding["decision"]> {
  const latest = new Map<string, RunRecordFinding["decision"]>();
  const ordered = [...records].sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  for (const { roundId, payload } of ordered) {
    if (roundId === null) continue;
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) continue;
    const { action, findingId, decision } = payload as Readonly<Record<string, unknown>>;
    if (action !== "finding-decision" || typeof findingId !== "string") continue;
    if (typeof decision !== "string" || !decisions.has(decision)) continue;
    const place = findingPlace(findingId);
    if (place === undefined) continue;
    latest.set(`${roundId}|${place}`, decision as RunRecordFinding["decision"]);
  }
  return latest;
}

function recordFinding(
  finding: FindingRecord,
  decided: ReadonlyMap<string, RunRecordFinding["decision"]>,
): RunRecordFinding {
  const place = findingPlace(finding.id);
  return {
    id: finding.id,
    code: finding.code,
    category: finding.category,
    severity: finding.severity,
    message: finding.message,
    decision:
      (place === undefined ? undefined : decided.get(`${finding.roundId}|${place}`)) ?? "pending",
    ...(finding.requirementId === null ? {} : { requirementId: finding.requirementId }),
    ...(finding.sectionId === null ? {} : { sectionId: finding.sectionId }),
    ...(finding.claimId === null ? {} : { claimId: finding.claimId }),
  };
}

/** The writer calls of a run's history in order, with their content-free sizes (#3418). */
export function writerCalls(history: readonly ExecutionRecord[]): RunRecordWriterCall[] {
  return history.flatMap((record): RunRecordWriterCall[] => {
    if (record.step !== "author" && record.step !== "revision") return [];
    return [
      {
        round: record.round,
        step: record.step,
        status: record.status,
        ...(record.attempt === undefined ? {} : { attempt: record.attempt }),
        ...(record.revisionMode === undefined ? {} : { revisionMode: record.revisionMode }),
        ...(record.draftSizes === undefined ? {} : { draftSizes: { ...record.draftSizes } }),
        ...(record.diagnosticCounts === undefined
          ? {}
          : {
              diagnosticCounts: record.diagnosticCounts.map(({ code, count }) => ({ code, count })),
            }),
      },
    ];
  });
}

/**
 * A round's state as the record reports it. A round's row is written once and never changes, so
 * it keeps the state of the moment it was first saved: a round saved while its revision had
 * failed read `provider-error` after the retry finished it. The run's current round reports the
 * run's state, and a round a later one followed reports `revised`.
 */
export function recordRoundState(
  round: { readonly number: number; readonly state: string },
  run: { readonly round: number; readonly state: string },
  lastSavedRound: number | undefined,
): string {
  if (round.number === run.round) return run.state;
  // A later round's version was checked, then set aside for the run's current one (#4007).
  if (round.number > run.round && round.state === "awaiting-approval") return "passed-over";
  if (lastSavedRound !== undefined && round.number < lastSavedRound) return "revised";
  return round.state;
}

/**
 * What one run recorded about how it worked (#3391): its application plan, each round's findings
 * with the person's decisions, and its prompt versions. Resolves to `undefined` for an unknown run
 * or one of another workspace. Reads only what the run already recorded.
 */
export async function readRunRecord(command: RunRecordCommand): Promise<RunRecord | undefined> {
  const root = resolve(command.root);
  const config = await readWorkspace(root);
  const factory = storageFactory();
  if (factory.hasHistory !== undefined && !(await factory.hasHistory(root))) return undefined;
  const storage = await factory.open(root);
  try {
    const snapshot = await createStorageRunStore(storage).loadRun(command.runId);
    if (snapshot === undefined || snapshot.workspaceId !== config.id) return undefined;
    const contextRecord = await storage.getContextSnapshot(snapshot.contextSnapshotId);
    const context =
      contextRecord === undefined
        ? undefined
        : (contextSnapshotSchema.parse(contextRecord.payload) as unknown as ContextSnapshot);
    const planEvent = await storage.auditEvents.findLatestAuditEvent({
      workspaceId: config.id,
      eventType: applicationPlanEventType,
      entityType: "run",
      entityId: snapshot.runId,
    });
    const plan =
      planEvent === undefined ? undefined : parseRunApplicationPlanPayload(planEvent.payload);
    const selectionEvent = await storage.auditEvents.findLatestAuditEvent({
      workspaceId: config.id,
      eventType: cvSelectionEventType,
      entityType: "run",
      entityId: snapshot.runId,
    });
    const cvSelection =
      selectionEvent === undefined
        ? undefined
        : runCvSelectionRecordSchema.safeParse(selectionEvent.payload).data;
    const decided = decisionsByRoundPlace(await storage.listDecisions(snapshot.runId));
    const findings = await storage.listFindings(snapshot.runId);
    const savedRounds = [...(await storage.listRounds(snapshot.runId))].sort(
      (left, right) => left.number - right.number,
    );
    const lastSavedRound = savedRounds.at(-1)?.number;
    const rounds = savedRounds.map(({ id, number, state }) => ({
      number,
      state: recordRoundState({ number, state }, snapshot, lastSavedRound),
      findings: findings
        .filter(({ roundId }) => roundId === id)
        .map((finding) => recordFinding(finding, decided)),
    }));
    const inputFingerprint = runInputFingerprint(context, snapshot.executionHistory);
    return {
      runId: snapshot.runId,
      applicationPlan:
        plan === undefined ? null : { plan: plan.plan, review: plan.review, revised: plan.revised },
      rounds,
      promptVersions:
        context === undefined
          ? null
          : {
              author: context.modelConfiguration.author.promptTemplateVersion,
              critic: context.modelConfiguration.critic.promptTemplateVersion,
            },
      writerCalls: writerCalls(snapshot.executionHistory),
      ...(cvSelection === undefined ? {} : { cvSelection }),
      ...(inputFingerprint === undefined ? {} : { inputFingerprint }),
    };
  } finally {
    await storage.close();
  }
}
