import { randomUUID } from "node:crypto";

import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type { RunState, RunTracer } from "@draft-loop/orchestrator";
import type { AuditTrailStoragePort } from "@draft-loop/storage";

import {
  type RequirementEvidenceMap,
  requirementEvidenceMapAuditPayload,
  requirementEvidenceMapPreflightLine,
} from "./requirement-evidence-map.js";
import { type ReadingTurn, runModelWait } from "./run-model-wait.js";
import { runPhaseTracer } from "./run-phase-spans.js";

/*
 * Records a run's requirement-evidence map beside the run instead of before it (#4129). Building
 * the map reads every eligible passage with the local model, which takes minutes on a large career
 * record. On a full-source run with the default uses, the map is only shown to the person. A run
 * that writes, picks or grades from the map awaits the same memoized map itself, so what a model
 * receives never depends on which of the two finishes first. The passages are read only while the
 * run waits for a model (#4163), then without waiting once the run's work is over.
 */

export interface RunEvidenceMapRetrieval {
  /**
   * The run's memoized map; `signal` stops the build between two passages. Each passage takes its
   * `turn`, until a caller that gives none needs the map.
   */
  readonly requirementEvidenceMap?: (
    signal?: AbortSignal,
    turn?: ReadingTurn,
  ) => Promise<RequirementEvidenceMap | undefined>;
  /** The map's chunks, so the event records where each candidate came from (#3009). */
  readonly fullSourceEvidence?: () => Promise<readonly ScoredEvidenceChunk[]>;
}

export interface RunEvidenceMapRecording {
  /**
   * Runs `work` while the map is built. Work that failed, or left the run to be continued later,
   * ends the build at once, so a retry does not wait for it. Otherwise the map is recorded before
   * this returns. A map that cannot be recorded is reported and never fails the run.
   */
  readonly beside: <Result extends { readonly state: RunState }>(
    tracer: RunTracer | undefined,
    work: () => Promise<Result>,
  ) => Promise<Result>;
}

/** A recording for a run that has no map to build. */
export const noRunEvidenceMapRecording: RunEvidenceMapRecording = {
  beside: (_tracer, work) => work(),
};

/** States a later job or the person continues from; that run records the map. */
const continuedLater: ReadonlySet<RunState> = new Set(["provider-error", "paused", "stopped"]);

export function runEvidenceMapRecording(
  storage: Pick<AuditTrailStoragePort, "appendAuditEvent">,
  retrieval: RunEvidenceMapRetrieval,
  workspaceId: string,
  runId: string,
  write: (line: string) => void,
): RunEvidenceMapRecording {
  const build = retrieval.requirementEvidenceMap;
  if (build === undefined) return noRunEvidenceMapRecording;

  /** Shows and records the map; content-free, ids and scores only. */
  const record = async (signal: AbortSignal, turn: ReadingTurn | undefined): Promise<void> => {
    const map = await build(signal, turn);
    if (map === undefined || signal.aborted) return;
    write(requirementEvidenceMapPreflightLine(map));
    await storage.appendAuditEvent({
      id: `requirement-evidence-map:${runId}:${randomUUID()}`,
      workspaceId,
      eventType: "run.requirement-evidence-map",
      entityType: "run",
      entityId: runId,
      payload: requirementEvidenceMapAuditPayload(
        map,
        (await retrieval.fullSourceEvidence?.()) ?? [],
      ),
      createdAt: new Date().toISOString(),
    });
  };

  return {
    beside: async (tracer, work) => {
      const controller = new AbortController();
      const { signal } = controller;
      let workIsOver = false;
      const wait = tracer === undefined ? undefined : runModelWait(tracer);
      const turn: ReadingTurn | undefined =
        wait && ((hurried) => wait.turn(() => workIsOver || hurried()));
      const recording = () => record(signal, turn);
      const recorded = (
        tracer === undefined
          ? recording()
          : runPhaseTracer(tracer).tracePhase("requirement-evidence-map", recording)
      ).catch(() => {
        if (!signal.aborted) write("Requirement evidence: could not be recorded for this run");
      });
      try {
        const result = await work();
        if (continuedLater.has(result.state)) controller.abort();
        return result;
      } catch (error) {
        controller.abort();
        throw error;
      } finally {
        workIsOver = true;
        // The caller closes the storage next, so nothing may still be writing to it.
        await recorded;
      }
    },
  };
}
