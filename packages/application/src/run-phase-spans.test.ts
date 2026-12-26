import { createMemoryRunTracer } from "@draft-loop/orchestrator";
import type { ModelRequest, ModelResponse } from "@draft-loop/providers";
import { describe, expect, it } from "vitest";

import { digestLatency } from "./latency-trend.js";
import { runPhaseTracer } from "./run-phase-spans.js";

const request = { outputName: "draft_critique" } as ModelRequest;
const response = {
  output: { text: "A sentence of a draft." },
  usage: { inputTokens: 900, outputTokens: 120, totalTokens: 1020, cachedInputTokens: 700 },
} as unknown as ModelResponse;

describe("the run phase tracer", () => {
  it("times each model call inside the open attempt, with its name, model and tokens only", async () => {
    const memory = createMemoryRunTracer();
    const tracer = runPhaseTracer(memory);
    const workflow = tracer.startSpan("invoke_workflow", {});
    const attempt = tracer.startSpan("invoke_agent", { "draftloop.step": "critic" }, workflow);
    const retrieval = tracer.startSpan("retrieve_evidence", {}, attempt);
    retrieval.end("ok");
    const requests: ModelRequest[] = [];
    const adapter = tracer.traceCalls(
      {
        execute: async (sent: ModelRequest) => {
          requests.push(sent);
          return response;
        },
      },
      "openai",
      "gpt-6-terra",
    );

    expect(await adapter.execute(request)).toBe(response);
    expect(requests).toEqual([request]);
    expect(requests[0]).toBe(request);
    attempt.setAttributes({ "draftloop.round": 1 });
    attempt.end("ok");
    workflow.end("ok");

    expect(memory.spans().map(({ name, parentId, status }) => [name, parentId, status])).toEqual([
      ["invoke_workflow", null, "ok"],
      ["invoke_agent", 1, "ok"],
      ["retrieve_evidence", 2, "ok"],
      ["call_model", 2, "ok"],
    ]);
    expect(memory.spans()[1]?.attributes).toEqual({
      "draftloop.step": "critic",
      "draftloop.round": 1,
    });
    expect(memory.spans()[3]?.attributes).toEqual({
      "gen_ai.operation.name": "chat",
      "gen_ai.provider.name": "openai",
      "gen_ai.request.model": "gpt-6-terra",
      "draftloop.phase": "draft_critique",
      "gen_ai.usage.input_tokens": 900,
      "gen_ai.usage.output_tokens": 120,
      "gen_ai.usage.cache_read.input_tokens": 700,
    });
  });

  it("records a failed call's code and rethrows the same error", async () => {
    const memory = createMemoryRunTracer();
    const failure = Object.assign(new Error("The draft said something."), { code: "rate-limited" });
    const adapter = runPhaseTracer(memory).traceCalls(
      { execute: () => Promise.reject(failure) },
      "openai",
      "gpt-6-terra",
    );

    await expect(adapter.execute(request)).rejects.toBe(failure);
    expect(memory.spans()).toMatchObject([
      { parentId: null, status: "error", attributes: { "error.type": "rate-limited" } },
    ]);
    expect(JSON.stringify(memory.spans())).not.toContain("draft said");
  });

  it("times local work outside an attempt on its own", async () => {
    const memory = createMemoryRunTracer();
    const tracer = runPhaseTracer(memory);
    tracer.startSpan("invoke_agent", {}).end("ok");

    expect(await tracer.tracePhase("coverage-candidates", async () => 7)).toBe(7);
    expect(memory.spans()[1]).toMatchObject({
      name: "run_phase",
      parentId: null,
      status: "ok",
      attributes: { "draftloop.phase": "coverage-candidates" },
    });
  });

  it("reports calls and phases by name in the daily digest", () => {
    expect(
      digestLatency([
        {
          name: "call_model",
          attributes: { "draftloop.phase": "omission_check", "gen_ai.request.model": "terra" },
          durationMs: 40,
        },
        {
          name: "run_phase",
          attributes: { "draftloop.phase": "coverage-candidates" },
          durationMs: 30,
        },
      ]).map(({ operation, step, model }) => [operation, step, model]),
    ).toEqual([
      ["call_model", "omission_check", "terra"],
      ["run_phase", "coverage-candidates", "none"],
    ]);
  });
});
