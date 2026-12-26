import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type { TextEmbedder } from "@draft-loop/embeddings";
import { createMemoryRunTracer } from "@draft-loop/orchestrator";
import type { ModelRequest, ModelResponse } from "@draft-loop/providers";
import type { RetrievalPort } from "@draft-loop/storage";
import { describe, expect, it, vi } from "vitest";

import type { EvidenceModeDecision } from "./full-source-evidence.js";
import type { RequirementEvidenceMap } from "./requirement-evidence-map.js";
import { withRequirementPickedEvidence } from "./requirement-picked-evidence.js";
import { runEvidenceMapRecording } from "./run-evidence-map-recording.js";
import { runPhaseTracer } from "./run-phase-spans.js";
import { withRequirementEvidenceMap } from "./run-requirement-evidence-map.js";

const keywordMap: RequirementEvidenceMap = {
  mode: "keyword",
  reason: "no-model",
  chunkCount: 1,
  entries: [{ requirementId: "r1", candidates: [{ chunkId: "c1", origin: "keyword" }] }],
};

function setup(build: (signal?: AbortSignal) => Promise<RequirementEvidenceMap | undefined>) {
  const lines: string[] = [];
  const events: unknown[] = [];
  const recording = runEvidenceMapRecording(
    {
      appendAuditEvent: vi.fn(async (event: unknown) => {
        events.push(event);
        return event as never;
      }),
    },
    { requirementEvidenceMap: build },
    "workspace",
    "run-1",
    (line) => lines.push(line),
  );
  return { lines, events, recording };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const abortable = (signal?: AbortSignal) =>
  new Promise<never>((_, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason));
  });

describe("recording the requirement-evidence map beside a run", () => {
  it("starts the run's work before the map is ready, and records the map before returning", async () => {
    const map = deferred<RequirementEvidenceMap>();
    const { events, recording } = setup(() => map.promise);
    const order: string[] = [];
    const tracer = createMemoryRunTracer();

    const finished = recording
      .beside(tracer, async () => {
        order.push("work");
        return { state: "awaiting-approval" as const };
      })
      .then((result) => {
        order.push("returned");
        return result;
      });
    await vi.waitFor(() => expect(order).toEqual(["work"]));
    expect(events).toEqual([]);

    map.resolve(keywordMap);
    expect(await finished).toEqual({ state: "awaiting-approval" });
    expect(events).toMatchObject([
      { eventType: "run.requirement-evidence-map", entityId: "run-1" },
    ]);
    expect(tracer.spans()).toMatchObject([
      { name: "run_phase", attributes: { "draftloop.phase": "requirement-evidence-map" } },
    ]);
  });

  it.each(["provider-error", "paused", "stopped"] as const)(
    "ends the build when the run is left %s",
    async (state) => {
      const { events, lines, recording } = setup(abortable);
      expect(await recording.beside(undefined, async () => ({ state }))).toEqual({ state });
      expect(events).toEqual([]);
      expect(lines).toEqual([]);
    },
  );

  it("ends the build when the run fails, and keeps the run's own error", async () => {
    const { events, recording } = setup(abortable);
    await expect(
      recording.beside(undefined, () => Promise.reject(new Error("the run failed"))),
    ).rejects.toThrow("the run failed");
    expect(events).toEqual([]);
  });

  it("never fails a finished run when the map cannot be recorded", async () => {
    const { lines, recording } = setup(() => Promise.reject(new Error("the store is gone")));
    expect(
      await recording.beside(undefined, async () => ({ state: "awaiting-approval" as const })),
    ).toEqual({ state: "awaiting-approval" });
    expect(lines).toEqual(["Requirement evidence: could not be recorded for this run"]);
  });

  it("reads passages only while the run waits for a model, then finishes at once", async () => {
    vi.useFakeTimers();
    try {
      const reads: string[] = [];
      const embedder: TextEmbedder = {
        identity: {} as TextEmbedder["identity"],
        embed: async (texts) => {
          reads.push(...texts);
          return texts.map(() => new Float32Array([1, 0]));
        },
        dispose: async () => undefined,
      };
      const chunks = Array.from({ length: 40 }, (_, index) => ({
        id: `c${index}`,
        sourceId: "s1",
        text: `alpha ${index}`,
        lineStart: 1,
        lineEnd: 1,
        score: 1,
      })) as unknown as ScoredEvidenceChunk[];
      const mapped = withRequirementEvidenceMap(
        {
          port: { queryEvidence: async () => [] } as RetrievalPort,
          evidenceModeDecision: async () =>
            ({
              requestedMode: "full-source",
              effectiveMode: "full-source",
            }) as EvidenceModeDecision,
          fullSourceEvidence: async () => chunks,
        },
        { requirements: [{ id: "r1", text: "lead", priority: "must" }] } as never,
        {
          tier: "97m",
          modelService: {
            status: async () => ({ state: "ready", modelDirectory: "/models" }) as never,
          },
          createEmbedder: async () => embedder,
          relevanceFloor: { maxMarginFromTop: 0.05, minimumScore: 0.5 },
        },
      );
      const { events, recording } = setup(mapped.requirementEvidenceMap);
      const tracer = createMemoryRunTracer();
      const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
      const adapter = runPhaseTracer(tracer).traceCalls(
        {
          company: "anthropic",
          execute: async () => {
            await pause(4_000);
            return {} as ModelResponse;
          },
        } as never,
        "anthropic",
        "model",
      );
      const counts: number[] = [];

      const finished = recording.beside(tracer, async () => {
        await pause(10_000);
        counts.push(reads.length);
        await adapter.execute({} as ModelRequest).catch(() => undefined);
        counts.push(reads.length);
        await pause(10_000);
        counts.push(reads.length);
        return { state: "awaiting-approval" as const };
      });
      await vi.advanceTimersByTimeAsync(24_500);
      await finished;

      expect(counts[0]).toBe(0);
      expect(counts[1]).toBeGreaterThan(0);
      expect(counts[1]).toBeLessThan(chunks.length);
      expect(counts[2]).toBe(counts[1]);
      expect(reads).toHaveLength(chunks.length + 1);
      expect(events).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("still makes a capped run wait for the map it writes from", async () => {
    const chunk = (id: string, text: string) =>
      ({
        id,
        sourceId: "s1",
        text,
        lineStart: 1,
        lineEnd: 1,
        score: 1,
      }) as unknown as ScoredEvidenceChunk;
    const release = deferred<void>();
    const embedder: TextEmbedder = {
      identity: {} as TextEmbedder["identity"],
      embed: async (texts) => {
        await release.promise;
        return texts.map((text) => new Float32Array(/alpha|lead/u.test(text) ? [1, 0] : [0, 1]));
      },
      dispose: async () => undefined,
    };
    const context = { requirements: [{ id: "r1", text: "lead", priority: "must" }] } as never;
    const mapped = withRequirementEvidenceMap(
      {
        port: { queryEvidence: async () => [] } as RetrievalPort,
        evidenceModeDecision: async () =>
          ({
            requestedMode: "full-source",
            effectiveMode: "retrieval",
            fallbackReason: "cost-cap-exceeded",
            budgetCharacters: 100,
          }) as EvidenceModeDecision,
        fullSourceEvidence: async () => [chunk("c1", "beta"), chunk("c2", "alpha")],
      },
      context,
      {
        tier: "97m",
        modelService: {
          status: async () => ({ state: "ready", modelDirectory: "/models" }) as never,
        },
        createEmbedder: async () => embedder,
        relevanceFloor: { maxMarginFromTop: 0.05, minimumScore: 0.5 },
      },
    );
    const { port } = withRequirementPickedEvidence(mapped, context, { useEvidenceMap: true });
    const { recording } = setup(mapped.requirementEvidenceMap);
    let picked: readonly string[] | undefined;

    const finished = recording.beside(undefined, async () => {
      picked = (await port.queryEvidence("lead", { workspaceId: "w" })).map(({ id }) => id);
      return { state: "awaiting-approval" as const };
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(picked).toBeUndefined();

    release.resolve();
    await finished;
    expect(picked).toEqual(["c2"]);
  });
});
