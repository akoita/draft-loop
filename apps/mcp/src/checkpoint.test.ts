import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  type CheckpointState,
  checkpointReason,
  fileCheckpointState,
  journalScope,
  parseTranscript,
  reachedCheckpoint,
  repositoryOptOutMarker,
} from "./checkpoint.js";
import { checkpointAdvice, runStopHook, stopHookRecordReason } from "./hook.js";

const start = Date.parse("2026-12-05T10:00:00.000Z");
const at = (minute: number) => new Date(start + minute * 60_000).toISOString();

const person = (minute: number, text: string) => ({
  type: "user",
  timestamp: at(minute),
  message: { content: text },
});
const agent = (minute: number, text: string) => ({
  type: "assistant",
  timestamp: at(minute),
  message: { content: [{ type: "text", text }] },
});
const tool = (minute: number, name = "Bash", command = "psql -c 'explain analyze ...'") => ({
  type: "assistant",
  timestamp: at(minute),
  message: { content: [{ type: "tool_use", name, input: { command } }] },
});

/** A debugging session: a question, `calls` tool calls spread over `minutes`, then an ending. */
function session(options: {
  readonly calls?: number;
  readonly minutes?: number;
  readonly personEnd?: string;
  readonly agentEnd?: string;
  readonly extra?: readonly unknown[];
}) {
  const calls = options.calls ?? 30;
  const minutes = options.minutes ?? 40;
  return [
    person(0, "Search pages are slow at peak, can you help me find why?"),
    ...Array.from({ length: calls }, (_, index) => tool(((index + 1) * minutes) / (calls + 1))),
    ...(options.extra ?? []),
    agent(minutes, options.agentEnd ?? "Here is the query plan."),
    ...(options.personEnd === undefined ? [] : [person(minutes + 1, options.personEnd)]),
  ];
}

const lines = (entries: readonly unknown[]) =>
  entries.map((entry) => JSON.stringify(entry)).join("\n");

function memoryState(initial: Record<string, string> = {}): CheckpointState & {
  saved: Record<string, string>;
} {
  const holder = {
    saved: { ...initial },
    async read() {
      return { ...holder.saved };
    },
    async write(state: Record<string, string>) {
      holder.saved = { ...state };
    },
  };
  return holder;
}

describe("reachedCheckpoint", () => {
  it("asks after long work the person says is fixed", () => {
    expect(
      reachedCheckpoint(
        parseTranscript(lines(session({ personEnd: "it works now, thanks" }))),
        undefined,
      ),
    ).toBe(true);
  });

  it("asks when the agent states a confirmed root cause", () => {
    const entries = session({
      agentEnd: "The root cause was a missing composite index; confirmed on a copy.",
    });
    expect(reachedCheckpoint(parseTranscript(lines(entries)), undefined)).toBe(true);
  });

  it("asks in French", () => {
    expect(
      reachedCheckpoint(
        parseTranscript(lines(session({ personEnd: "ça marche, merci" }))),
        undefined,
      ),
    ).toBe(true);
  });

  it.each([
    ["short work", { calls: 8, personEnd: "fixed" }],
    ["quick work", { minutes: 10, personEnd: "fixed" }],
    ["an open investigation", { personEnd: "still slow, let's look tomorrow" }],
  ])("stays quiet after %s", (_label, options) => {
    expect(reachedCheckpoint(parseTranscript(lines(session(options))), undefined)).toBe(false);
  });

  it("stays quiet when the agent already looked at the journal", () => {
    const entries = session({
      personEnd: "fixed",
      extra: [tool(39, "mcp__redakloop__list_work")],
    });
    expect(reachedCheckpoint(parseTranscript(lines(entries)), undefined)).toBe(false);
  });

  it("stays quiet when the person asked to leave the session out", () => {
    const entries = [person(0, "Don't journal this session."), ...session({ personEnd: "fixed" })];
    expect(reachedCheckpoint(parseTranscript(lines(entries)), undefined)).toBe(false);
  });

  it("counts only the work since the last checkpoint", () => {
    const entries = parseTranscript(lines(session({ personEnd: "fixed" })));
    expect(reachedCheckpoint(entries, start + 30 * 60_000)).toBe(false);
  });
});

describe("the Stop hook's checkpoint", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "redakloop-mcp-checkpoint-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function input(entries: readonly unknown[], extra: Record<string, unknown> = {}) {
    const transcriptPath = join(root, "transcript.jsonl");
    await writeFile(transcriptPath, lines(entries));
    return JSON.stringify({
      transcript_path: transcriptPath,
      session_id: "s-1",
      cwd: root,
      ...extra,
    });
  }

  const now = () => start + 42 * 60_000;

  it("hands concluded work back to the agent once, then waits an hour", async () => {
    const state = memoryState();
    const hookInput = await input(session({ personEnd: "it works" }));

    const first = await runStopHook(hookInput, "record", { state, now });
    expect(JSON.parse(first)).toEqual({ decision: "block", reason: checkpointReason });
    expect(state.saved["s-1"]).toBe(new Date(now()).toISOString());

    expect(await runStopHook(hookInput, "record", { state, now })).toBe("");
  });

  it("shows the person one line in advise mode", async () => {
    const output = await runStopHook(await input(session({ personEnd: "it works" })), "advise", {
      state: memoryState(),
      now,
    });
    expect(JSON.parse(output)).toEqual({ systemMessage: checkpointAdvice });
  });

  it("asks only about merges with the merges scope", async () => {
    const output = await runStopHook(await input(session({ personEnd: "it works" })), "record", {
      scope: "merges",
      state: memoryState(),
      now,
    });
    expect(output).toBe("");
  });

  it("keeps the merge reason when the turn also merged", async () => {
    const entries = [
      ...session({}),
      person(41, "merge it"),
      tool(42, "Bash", "gh pr merge 7 --squash"),
    ];
    const output = await runStopHook(await input(entries), "record", { state: memoryState(), now });
    expect(JSON.parse(output)).toEqual({ decision: "block", reason: stopHookRecordReason });
  });

  it("stays quiet in a repository whose instructions turn it off", async () => {
    await writeFile(join(root, "AGENTS.md"), `# Rules\n\n${repositoryOptOutMarker}\n`);
    const entries = [...session({}), person(41, "merge it"), tool(42, "Bash", "gh pr merge 7")];
    expect(await runStopHook(await input(entries), "record", { state: memoryState(), now })).toBe(
      "",
    );
    expect(
      await runStopHook(await input(session({ personEnd: "fixed" })), "record", {
        state: memoryState(),
        now,
      }),
    ).toBe("");
  });

  it("drops sessions older than a week from the state", async () => {
    const state = memoryState({ old: "2026-11-01T00:00:00.000Z", recent: at(-60 * 24) });
    await runStopHook(await input(session({ personEnd: "fixed" })), "record", { state, now });
    expect(Object.keys(state.saved).sort()).toEqual(["recent", "s-1"]);
  });
});

describe("checkpoint settings", () => {
  it("reads the scope, defaulting to skills", () => {
    expect(journalScope("merges")).toBe("merges");
    expect(journalScope(" MERGES ")).toBe("merges");
    expect(journalScope(undefined)).toBe("skills");
    expect(journalScope("anything")).toBe("skills");
  });

  it("keeps the state in a private file and reads a broken one as empty", async () => {
    const root = await mkdtemp(join(tmpdir(), "redakloop-mcp-state-"));
    try {
      const path = join(root, "nested", "journal-checkpoints.json");
      const state = fileCheckpointState(path);
      expect(await state.read()).toEqual({});
      await state.write({ "s-1": at(0) });
      expect(await state.read()).toEqual({ "s-1": at(0) });
      await writeFile(path, "not json");
      expect(await state.read()).toEqual({});
      expect(await readFile(path, "utf8")).toBe("not json");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
