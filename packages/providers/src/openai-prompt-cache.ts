import { createHash } from "node:crypto";

import type {
  ResponseCreateParamsNonStreaming,
  ResponseInputText,
} from "openai/resources/responses/responses.js";

import type { JsonValue, ModelRequest } from "./index.js";
import { stableInputParts } from "./prompt-cache-parts.js";

type PromptLayout = Pick<
  ResponseCreateParamsNonStreaming,
  "instructions" | "input" | "prompt_cache_key" | "prompt_cache_options"
>;

function isJsonObject(value: JsonValue): value is { readonly [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The same for every run that sends this shared part, and says nothing about whose it is. */
const sharedCacheKey = (instructions: string, shared: string): string =>
  createHash("sha256").update(instructions).update("\0").update(shared).digest("hex");

/**
 * The instructions, input and prompt-cache settings of an OpenAI request.
 *
 * OpenAI's implicit cache writes a breakpoint at the end of every prompt, at a price above
 * uncached input, and a later call reads it only if it repeats that whole prompt. Calls of a run
 * differ after their shared prefix, so every request turns the implicit breakpoint off.
 *
 * - **Without a cache layout:** the request caches nothing and sends the system prompt and the
 *   input as one JSON message, as it always has.
 * - **With one:** the run-stable instructions come first, then the run-stable input members as
 *   one JSON part carrying the request's only breakpoint, or two when other runs share the first. The call's own instructions and the
 *   rest of the input follow it, and the run's context snapshot keys the cache, so later calls
 *   of the run read the prefix instead of writing it again. A part shared by several runs keys the
 *   cache itself, since each run has its own snapshot.
 */
export function openAIPromptLayout(
  request: Pick<ModelRequest, "systemPrompt" | "input" | "promptCache" | "contextSnapshotId">,
  serialize: (value: JsonValue) => string,
): PromptLayout {
  const { promptCache, input } = request;
  const explicitOnly = { prompt_cache_options: { mode: "explicit" as const } };
  if (
    promptCache === undefined ||
    !isJsonObject(input) ||
    promptCache.stableInputMembers < 1 ||
    promptCache.stableInputMembers > Object.keys(input).length
  ) {
    return {
      instructions: request.systemPrompt,
      input: [{ role: "user", content: [{ type: "input_text", text: serialize(input) }] }],
      ...explicitOnly,
    };
  }
  const entries = Object.entries(input);
  const perCall = Object.fromEntries(entries.slice(promptCache.stableInputMembers));
  const stable = stableInputParts(input, promptCache).map(serialize);
  const content: ResponseInputText[] = stable.map((text) => ({
    type: "input_text",
    text,
    prompt_cache_breakpoint: { mode: "explicit" },
  }));
  if (promptCache.callInstructions.trim() !== "") {
    content.push({ type: "input_text", text: promptCache.callInstructions });
  }
  if (Object.keys(perCall).length > 0) {
    content.push({ type: "input_text", text: serialize(perCall) });
  }
  return {
    instructions: promptCache.systemPrompt,
    input: [{ role: "user", content }],
    prompt_cache_key:
      stable.length > 1
        ? sharedCacheKey(promptCache.systemPrompt, stable[0] as string)
        : request.contextSnapshotId,
    ...explicitOnly,
  };
}
