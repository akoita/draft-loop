import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { asClaudeTranscript, mergeCodexHooks } from "./codex-hook.js";
import { runStopHook, stopHookRecordReason, turnNeedsAdvice } from "./hook.js";

// The shape of a Codex rollout: one `response_item` line per message or tool call.
const message = (role: string, text: string) => ({
  timestamp: "2026-12-05T10:00:00.000Z",
  type: "response_item",
  payload: {
    type: "message",
    role,
    content: [{ type: role === "user" ? "input_text" : "output_text", text }],
  },
});
const shell = (command: string[]) => ({
  timestamp: "2026-12-05T10:01:00.000Z",
  type: "response_item",
  payload: {
    type: "function_call",
    name: "shell",
    arguments: JSON.stringify({ command }),
    call_id: "call_1",
  },
});
const mcpCall = (name: string) => ({
  type: "response_item",
  payload: { type: "function_call", name, arguments: "{}", call_id: "call_2" },
});
const lines = (...entries: unknown[]) => entries.map((entry) => JSON.stringify(entry)).join("\n");

describe("Codex transcripts", () => {
  it("finds a merge in a Codex rollout", () => {
    const rollout = lines(
      { type: "session_meta", payload: { id: "s-1" } },
      message("user", "<environment_context>cwd</environment_context>"),
      message("user", "merge it"),
      shell(["bash", "-lc", "gh pr merge 12 --squash"]),
      message("assistant", "Merged."),
    );
    expect(turnNeedsAdvice(asClaudeTranscript(rollout))).toBe(true);
  });

  it("sees the journal checked through an MCP tool", () => {
    const rollout = lines(
      message("user", "merge it"),
      shell(["bash", "-lc", "gh pr merge 12"]),
      mcpCall("redakloop__list_work"),
    );
    expect(turnNeedsAdvice(asClaudeTranscript(rollout))).toBe(false);
  });

  it("leaves a Claude Code transcript unchanged", () => {
    const transcript = lines({ type: "user", message: { content: "hi" } });
    expect(asClaudeTranscript(transcript)).toBe(transcript);
  });

  describe("the Stop hook under Codex", () => {
    let root: string;
    beforeEach(async () => {
      root = await mkdtemp(join(tmpdir(), "redakloop-mcp-codex-"));
    });
    afterEach(async () => {
      await rm(root, { recursive: true, force: true });
    });

    it("hands merged work back with the same reason", async () => {
      const transcriptPath = join(root, "rollout.jsonl");
      await writeFile(
        transcriptPath,
        lines(message("user", "ship it"), shell(["bash", "-lc", "git push origin main"])),
      );
      const output = await runStopHook(
        JSON.stringify({
          transcript_path: transcriptPath,
          session_id: "s-1",
          cwd: root,
          hook_event_name: "Stop",
          stop_hook_active: false,
        }),
      );
      expect(JSON.parse(output)).toEqual({ decision: "block", reason: stopHookRecordReason });
    });
  });
});

describe("mergeCodexHooks", () => {
  it("keeps other hooks and adds the Stop hook once", () => {
    const first = mergeCodexHooks(
      { description: "mine", hooks: { PreToolUse: [] } },
      "redakloop-mcp",
    );
    expect(mergeCodexHooks(first, "redakloop-mcp")).toEqual(first);
    expect(first).toEqual({
      description: "mine",
      hooks: {
        PreToolUse: [],
        Stop: [{ hooks: [{ type: "command", command: "redakloop-mcp hook stop", timeout: 30 }] }],
      },
    });
  });
});
