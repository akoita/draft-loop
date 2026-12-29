import { describe, expect, it } from "vitest";

import {
  anthropicCacheLifetime,
  anthropicPromptLayout,
  anthropicSharedOutput,
} from "./anthropic-prompt-cache.js";
import {
  AnthropicAdapter,
  type AnthropicClient,
  type ModelRequest,
  type PromptCacheLayout,
} from "./index.js";
import { model } from "./shared.test-support.js";

type Params = Parameters<AnthropicClient["messages"]["create"]>[0];

const input = {
  context: { role: "Platform engineer" },
  retrievedEvidence: [{ id: "e1" }],
  round: 2,
  findings: [],
};

const promptCache: PromptCacheLayout = {
  systemPrompt: "Write the CV.",
  callInstructions: " Revise the draft.",
  stableInputMembers: 2,
};

const cached: Pick<ModelRequest, "systemPrompt" | "input" | "promptCache" | "outputName"> = {
  systemPrompt: "Write the CV. Revise the draft.",
  input,
  promptCache,
  outputName: "answer_schema",
};

describe("Anthropic prompt layout", () => {
  it("sends the request as before without a cache layout", () => {
    expect(
      anthropicPromptLayout(
        { systemPrompt: "Answer.", input, outputName: "answer_schema" },
        JSON.stringify,
      ),
    ).toEqual({
      system: "Answer.",
      messages: [{ role: "user", content: JSON.stringify(input) }],
    });
  });

  it("puts the run-stable input first, behind one one-hour breakpoint, then the call's part", () => {
    expect(anthropicPromptLayout(cached, JSON.stringify)).toEqual({
      system: "Write the CV.",
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: JSON.stringify({
                context: input.context,
                retrievedEvidence: input.retrievedEvidence,
              }),
              cache_control: { type: "ephemeral", ttl: "1h" },
            },
            { type: "text", text: " Revise the draft." },
            { type: "text", text: JSON.stringify({ round: 2, findings: [] }) },
          ],
        },
      ],
    });
  });

  it("marks the breakpoint with the layout's five-minute lifetime when it declares one", () => {
    const layout = anthropicPromptLayout(
      { ...cached, promptCache: { ...promptCache, lifetime: "5m" } },
      JSON.stringify,
    );
    const content = layout.messages[0]?.content;
    expect(Array.isArray(content) && content[0]).toMatchObject({
      cache_control: { type: "ephemeral", ttl: "5m" },
    });
    expect(
      anthropicCacheLifetime({ ...cached, promptCache: { ...promptCache, lifetime: "5m" } }),
    ).toBe("5m");
    expect(anthropicCacheLifetime(cached)).toBe("1h");
    expect(anthropicCacheLifetime({ input: cached.input })).toBeUndefined();
  });

  it("ends the part other runs share at its own breakpoint, on the same lifetime", () => {
    const withShared = (sharedInputMembers: number) =>
      anthropicPromptLayout(
        { ...cached, promptCache: { ...promptCache, lifetime: "5m", sharedInputMembers } },
        JSON.stringify,
      ).messages[0]?.content;
    const cache_control = { type: "ephemeral", ttl: "5m" };
    expect(withShared(1)).toEqual([
      { type: "text", text: JSON.stringify({ context: input.context }), cache_control },
      {
        type: "text",
        text: JSON.stringify({ retrievedEvidence: input.retrievedEvidence }),
        cache_control,
      },
      { type: "text", text: " Revise the draft." },
      { type: "text", text: JSON.stringify({ round: 2, findings: [] }) },
    ]);
    // Nothing is left for the run's own part, so one breakpoint is enough.
    expect(withShared(2)).toHaveLength(3);
  });

  it("leaves out empty call instructions", () => {
    const layout = anthropicPromptLayout(
      { ...cached, promptCache: { ...promptCache, callInstructions: "" } },
      JSON.stringify,
    );

    expect(layout.messages[0]?.content).toHaveLength(2);
  });

  it.each([
    ["input that is not an object", { ...cached, input: ["a"] }],
    ["no stable member", { ...cached, promptCache: { ...promptCache, stableInputMembers: 0 } }],
    [
      "more stable members than the input has",
      { ...cached, promptCache: { ...promptCache, stableInputMembers: 5 } },
    ],
  ])("falls back to the plain layout for %s", (_name, request) => {
    expect(anthropicPromptLayout(request, JSON.stringify).system).toBe(request.systemPrompt);
  });

  it("carries the breakpoint on the Vertex AI route", async () => {
    const response = {
      id: "msg-1",
      content: [{ type: "text", text: '{"answer":"yes"}' }],
      model: model.modelId,
      stop_reason: "end_turn",
      usage: { input_tokens: 1, output_tokens: 1 },
    };
    let seen: Params | undefined;
    const client: AnthropicClient = {
      messages: {
        create: (params: Params) => {
          seen = params;
          return Object.assign(Promise.resolve(response), {
            withResponse: async () => ({ data: response, request_id: "vertex-request-1" }),
          }) as ReturnType<AnthropicClient["messages"]["create"]>;
        },
      },
    };
    const adapter = new AnthropicAdapter(client, { configuredModel: model, route: "vertex-ai" });

    await adapter.execute({
      ...cached,
      contextSnapshotId: "snapshot-1",
      model,
      outputSchema: {
        type: "object",
        properties: { answer: { type: "string" } },
        required: ["answer"],
        additionalProperties: false,
      },
      outputName: "answer_schema",
      dataPolicy: {
        allowTransmission: true,
        allowedCompanies: ["anthropic"],
        sensitiveData: false,
        sensitiveDataAcknowledged: false,
      },
    });

    const breakpoints = JSON.stringify(seen).match(/"cache_control"/gu) ?? [];
    expect(breakpoints).toHaveLength(1);
    expect(seen?.system).toBe("Write the CV.");
  });

  it("sends one output format for every output the prefix is shared by, and reads its own", async () => {
    const replies = [
      '{"output":{"plan":{"lead":"Payments"}}}',
      '{"output":{"draft":{"text":"Built tools."}}}',
      '{"output":{"plan":{"lead":"Payments"}}}',
    ];
    const seen: Params[] = [];
    const client: AnthropicClient = {
      messages: {
        create: (params: Params) => {
          seen.push(params);
          const response = {
            id: "msg-1",
            content: [{ type: "text", text: replies.shift() }],
            model: model.modelId,
            stop_reason: "end_turn",
            usage: { input_tokens: 1, output_tokens: 1 },
          };
          return Object.assign(Promise.resolve(response), {
            withResponse: async () => ({ data: response, request_id: "request-1" }),
          }) as ReturnType<AnthropicClient["messages"]["create"]>;
        },
      },
    };
    const adapter = new AnthropicAdapter(client, {
      configuredModel: model,
      retry: { maxRetries: 0 },
    });
    const objectWith = (name: string): ModelRequest["outputSchema"] => ({
      type: "object",
      properties: { [name]: { type: "string" } },
      required: [name],
      additionalProperties: false,
    });
    const outputSchemas = { plan: objectWith("lead"), draft: objectWith("text") };
    const call = (outputName: string) =>
      adapter.execute({
        ...cached,
        promptCache: { ...promptCache, outputSchemas },
        contextSnapshotId: "snapshot-1",
        model,
        outputSchema: outputSchemas[outputName as keyof typeof outputSchemas],
        outputName,
        dataPolicy: {
          allowTransmission: true,
          allowedCompanies: ["anthropic"],
          sensitiveData: false,
          sensitiveDataAcknowledged: false,
        },
      });

    expect((await call("plan")).output).toEqual({ lead: "Payments" });
    expect((await call("draft")).output).toEqual({ text: "Built tools." });
    await expect(call("draft")).rejects.toMatchObject({ code: "invalid-response" });

    const [plan, draft] = seen;
    expect(plan?.output_config?.format).toEqual(draft?.output_config?.format);
    expect(JSON.stringify(plan?.messages)).toContain('Return only the \\"plan\\" member');
    expect(JSON.stringify(draft?.messages)).toContain('Return only the \\"draft\\" member');
  });

  it("allows only the requested output after an answer with another call's output", async () => {
    const replies = [
      '{"output":{"plan":{"lead":"Payments"}}}',
      '{"output":{"draft":{"text":"Built tools."}}}',
    ];
    const seen: Params[] = [];
    const client: AnthropicClient = {
      messages: {
        create: (params: Params) => {
          seen.push(params);
          const response = {
            id: "msg-1",
            content: [{ type: "text", text: replies.shift() }],
            model: model.modelId,
            stop_reason: "end_turn",
            usage: { input_tokens: 10, output_tokens: 2 },
          };
          return Object.assign(Promise.resolve(response), {
            withResponse: async () => ({ data: response, request_id: "request-1" }),
          }) as ReturnType<AnthropicClient["messages"]["create"]>;
        },
      },
    };
    const adapter = new AnthropicAdapter(client, {
      configuredModel: model,
      retry: { maxRetries: 3, sleep: async () => undefined },
    });
    const objectWith = (name: string): ModelRequest["outputSchema"] => ({
      type: "object",
      properties: { [name]: { type: "string" } },
      required: [name],
      additionalProperties: false,
    });
    const outputSchemas = { plan: objectWith("lead"), draft: objectWith("text") };

    const answer = await adapter.execute({
      ...cached,
      promptCache: { ...promptCache, outputSchemas },
      contextSnapshotId: "snapshot-1",
      model,
      outputSchema: outputSchemas.draft,
      outputName: "draft",
      dataPolicy: {
        allowTransmission: true,
        allowedCompanies: ["anthropic"],
        sensitiveData: false,
        sensitiveDataAcknowledged: false,
      },
    });

    expect(answer.output).toEqual({ text: "Built tools." });
    // Both tries are billed.
    expect(answer.usage).toMatchObject({ inputTokens: 20, outputTokens: 4 });
    expect(seen).toHaveLength(2);
    const [first, second] = seen.map((params) => JSON.stringify(params.output_config?.format));
    expect(first).toContain('"plan"');
    expect(second).toContain('"draft"');
    expect(second).not.toContain('"plan"');
    expect(seen[1]?.messages).toEqual(seen[0]?.messages);
  });

  it("names another call's output that came back, and nothing for an unknown one", () => {
    const shared = anthropicSharedOutput({
      ...cached,
      promptCache: { ...promptCache, outputSchemas: { answer_schema: {}, plan: {} } },
    });
    expect(shared?.otherMember({ output: { plan: {} } })).toBe("plan");
    expect(shared?.otherMember({ output: { answer_schema: {} } })).toBeUndefined();
    expect(shared?.otherMember({ output: { secret: {} } })).toBeUndefined();
    expect(shared?.otherMember("plan")).toBeUndefined();
  });

  it("keeps the call's own output format when its output is not among the shared ones", () => {
    const request = { ...cached, promptCache: { ...promptCache, outputSchemas: { plan: {} } } };
    expect(anthropicSharedOutput(request)).toBeUndefined();
    expect(JSON.stringify(anthropicPromptLayout(request, JSON.stringify))).not.toContain(
      "Return only",
    );
  });
});
