/**
 * Codex support for the work journal Stop hook (#3452). Codex runs `Stop` command hooks from
 * `hooks.json` and continues the turn on `{"decision":"block","reason":...}`, like Claude Code;
 * its transcript is a rollout of `response_item` lines, which this module reads as the Claude Code
 * entries the hook already understands. Codex runs a new or changed hook only after the person
 * trusts it with `/hooks`.
 */

/** The hook `init --host codex` adds to `.codex/hooks.json`, or `~/.codex/hooks.json` with `--user`. */
export function codexHookEntry(command: string): Record<string, unknown> {
  return { hooks: [{ type: "command", command: `${command} hook stop`, timeout: 30 }] };
}

type Json = Record<string, unknown>;

function object(value: unknown): Json {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : {};
}

/**
 * Adds the Stop hook to a Codex `hooks.json`, keeping every other hook. A second run, or a hook
 * already pointing at the same command, changes nothing.
 */
export function mergeCodexHooks(current: Json, command: string): Json {
  const hooks = object(current.hooks);
  const stop = Array.isArray(hooks.Stop) ? (hooks.Stop as unknown[]) : [];
  const present = JSON.stringify(stop).includes(JSON.stringify(`${command} hook stop`));
  return {
    ...current,
    hooks: { ...hooks, Stop: present ? stop : [...stop, codexHookEntry(command)] },
  };
}

export const codexTrustLine =
  "Codex runs the work journal hook once you trust it: type /hooks in Codex and trust redakloop-mcp hook stop.";

interface RolloutLine {
  readonly timestamp?: unknown;
  readonly type?: unknown;
  readonly payload?: {
    readonly type?: unknown;
    readonly role?: unknown;
    readonly name?: unknown;
    readonly arguments?: unknown;
    readonly input?: unknown;
    readonly content?: unknown;
    readonly action?: { readonly command?: unknown };
  };
}

function texts(content: unknown): string[] {
  if (!Array.isArray(content)) return [];
  return content.flatMap((part) => {
    const text = (part as { text?: unknown }).text;
    return typeof text === "string" ? [text] : [];
  });
}

/** A shell command as one line, from an argument list or a JSON arguments string. */
function commandOf(value: unknown): string | undefined {
  if (Array.isArray(value)) return value.filter((part) => typeof part === "string").join(" ");
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as { command?: unknown; cmd?: unknown };
      return commandOf(parsed.command ?? parsed.cmd);
    } catch {
      return value;
    }
  }
  return undefined;
}

/** One rollout line as a Claude Code transcript entry, or nothing for lines the hook ignores. */
function entryOf(line: RolloutLine): Json | undefined {
  const { payload } = line;
  if (line.type !== "response_item" || payload === undefined) return undefined;
  const timestamp = typeof line.timestamp === "string" ? { timestamp: line.timestamp } : {};
  if (payload.type === "message" && (payload.role === "user" || payload.role === "assistant")) {
    const text = texts(payload.content).join("\n");
    // Codex sends its own context (instructions, environment) as user messages in tags.
    if (text === "" || (payload.role === "user" && text.trimStart().startsWith("<")))
      return undefined;
    return {
      type: payload.role,
      ...timestamp,
      message: { content: [{ type: "text", text }] },
    };
  }
  const call =
    payload.type === "function_call" || payload.type === "custom_tool_call"
      ? { name: payload.name, command: commandOf(payload.arguments ?? payload.input) }
      : payload.type === "local_shell_call"
        ? { name: "shell", command: commandOf(payload.action?.command) }
        : undefined;
  if (call === undefined || typeof call.name !== "string") return undefined;
  return {
    type: "assistant",
    ...timestamp,
    message: {
      content: [
        {
          type: "tool_use",
          name: call.name,
          input: call.command === undefined ? {} : { command: call.command },
        },
      ],
    },
  };
}

/**
 * A Codex rollout as Claude Code transcript lines; any other transcript comes back unchanged.
 * Only messages and tool calls are kept: what the hook needs to find merges and closure.
 */
export function asClaudeTranscript(transcript: string): string {
  const lines = transcript.split("\n").filter((line) => line.trim() !== "");
  const parsed = lines.map((line): RolloutLine | undefined => {
    try {
      return JSON.parse(line) as RolloutLine;
    } catch {
      return undefined;
    }
  });
  if (!parsed.some((line) => line?.type === "response_item")) return transcript;
  return parsed
    .flatMap((line) => {
      const entry = line === undefined ? undefined : entryOf(line);
      return entry === undefined ? [] : [JSON.stringify(entry)];
    })
    .join("\n");
}
