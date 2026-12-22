import type {
  AnthropicClient,
  JsonObject,
  ModelRequest,
  OpenAIClient,
} from "@draft-loop/providers";
import { AnthropicAdapter } from "@draft-loop/providers";

import type { ProviderClientFactories } from "../local-provider-adapter.js";

/*
 * The bench's stand-in for the two providers. It sits below the real adapters, where the SDK
 * clients do, so prompt layout, structured-output parsing, retries, usage and pricing all run as
 * they do in a paid review. No request leaves the process.
 */

export type BenchRecord = Readonly<Record<string, unknown>>;

/** One model call as the pipeline made it. */
export interface BenchCall {
  readonly provider: "anthropic" | "openai";
  /** The structured output the call asks for, which names the pipeline step. */
  readonly outputName: string;
  /** 1 for the review's first call of this step, 2 for its second. */
  readonly attempt: number;
  readonly input: BenchRecord;
}

/** Answers a call with its structured output, or throws as a provider would. */
export type BenchAnswer = (call: BenchCall) => unknown;

const charactersPerToken = 3.5;
const tokens = (text: string) => Math.ceil(text.length / charactersPerToken);

const isRecord = (value: unknown): value is BenchRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * An OpenAI request splits its input into text parts, some of them instructions. The parts that
 * are JSON objects, put together, are the input the pipeline built.
 */
function openAIInput(input: unknown): BenchRecord {
  const parts: string[] = [];
  const collect = (value: unknown): void => {
    if (typeof value === "string") parts.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
    else if (isRecord(value)) collect(value.content ?? value.text);
  };
  collect(input);
  const merged: Record<string, unknown> = {};
  for (const part of parts) {
    try {
      const value: unknown = JSON.parse(part);
      if (isRecord(value)) Object.assign(merged, value);
    } catch {
      // Instructions, not input.
    }
  }
  return merged;
}

/** Whether the answer goes under its step's name, as calls that share one schema ask. */
function sharesOutputSchema(request: ModelRequest<JsonObject>): boolean {
  const schemas = request.promptCache?.outputSchemas;
  return schemas !== undefined && Object.hasOwn(schemas, request.outputName);
}

export interface BenchModels {
  readonly factories: ProviderClientFactories;
  readonly calls: readonly BenchCall[];
}

export function benchModels(answer: BenchAnswer): BenchModels {
  const calls: BenchCall[] = [];
  const reply = (provider: BenchCall["provider"], outputName: string, input: BenchRecord) => {
    const attempt = calls.filter((call) => call.outputName === outputName).length + 1;
    const call: BenchCall = { provider, outputName, attempt, input };
    calls.push(call);
    return answer(call);
  };
  return {
    calls,
    factories: {
      anthropicRoute: (options) => ({
        execute: (request) => {
          const client: AnthropicClient = {
            messages: {
              create: async (parameters) => {
                const output = reply("anthropic", request.outputName, request.input);
                const text = JSON.stringify(
                  sharesOutputSchema(request)
                    ? { output: { [request.outputName]: output } }
                    : output,
                );
                return {
                  id: `bench-${calls.length}`,
                  type: "message",
                  role: "assistant",
                  model: request.model.modelId,
                  stop_reason: "end_turn",
                  stop_sequence: null,
                  content: [{ type: "text", text }],
                  usage: {
                    input_tokens: tokens(
                      JSON.stringify([parameters.system ?? "", parameters.messages]),
                    ),
                    output_tokens: tokens(text),
                  },
                };
              },
            },
          };
          return new AnthropicAdapter<JsonObject, JsonObject>(client, options).execute(request);
        },
      }),
      openai: () =>
        ({
          responses: {
            create: async (parameters: Parameters<OpenAIClient["responses"]["create"]>[0]) => {
              const format = parameters.text?.format;
              const outputName = format?.type === "json_schema" ? format.name : "unknown";
              const output = reply("openai", outputName, openAIInput(parameters.input));
              const text = JSON.stringify(output);
              const input = tokens(JSON.stringify(parameters.input));
              return {
                _request_id: `bench-${calls.length}`,
                output_text: text,
                usage: {
                  input_tokens: input,
                  output_tokens: tokens(text),
                  total_tokens: input + tokens(text),
                },
              };
            },
          },
        }) as unknown as OpenAIClient,
    },
  };
}
