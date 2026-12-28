import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/**
 * The work journal checkpoint (#3451): after long work that ended in closure, the Stop hook asks
 * the agent once to check whether the session resolved or explained something worth a note, even
 * without a pull request. A local gate decides when to ask and costs no model call; the agent,
 * which holds the whole session, applies the four tests of the guide and may record nothing.
 */

/** Which work the Stop hook asks about, from `REDAKLOOP_JOURNAL_SCOPE`. */
export type JournalScope = "skills" | "merges";

/** The scope `REDAKLOOP_JOURNAL_SCOPE` names; anything else is the default, `skills`. */
export function journalScope(value: string | undefined): JournalScope {
  return value?.trim().toLowerCase() === "merges" ? "merges" : "skills";
}

export const checkpointLimits = Object.freeze({
  /** Tool calls since the last checkpoint before the hook asks. */
  minimumToolCalls: 20,
  /** Minutes of work since the last checkpoint before the hook asks. */
  minimumMinutes: 20,
  /** Minutes between two checkpoints of one session. */
  minimumGapMinutes: 60,
  /** Days a session's checkpoint time is kept. */
  keepDays: 7,
});

/** What the agent reads at a checkpoint; it continues the turn once. */
export const checkpointReason =
  "Redakloop work journal checkpoint: this session did a long stretch of work that looks concluded. Record a note only if all four tests of draftloop://work-journal/guide hold: 1. a skill a job asks for (performance, scaling or load balancing, identity and auth, data, security, infrastructure, integrations, incidents, architecture); 2. closed with proof: shipped, a fix verified, a root cause confirmed, a setup working end to end or a decision written down; 3. the candidate framed the problem, chose between options or did hands-on steps; 4. call list_work first, and amend a pending note on the same topic instead of filing a second one; if it names this repository under repositories_read, leave out merged changes and record only what they cannot show, such as the candidate's reasons, own part or a measured result. Then call record_work with its outcome, verified_by unless it shipped, dedupe_key topic:<repository>/<short-slug>, visibility private unless the repository is public, and no host names, addresses, cloud resource names, log lines or secrets. Afterwards say one short line naming the note. If any test fails, record nothing and end the turn without mentioning the journal.";

/** The line that turns the hook off in a repository's AGENTS.md or CLAUDE.md. */
export const repositoryOptOutMarker = "<!-- redakloop:journal off -->";

/** Whole words or phrases, with letters outside ASCII counted as letters (`\b` does not). */
function words(alternatives: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, "iu");
}

/** The person asking for no journal checkpoint in this session, in English or French. */
const mutePhrase =
  /\b(?:don'?t|do not|no)\s+(?:journal|log)\s+(?:this|the)\s+session\b|\bpas de journal\b|\bne (?:journalise|note) pas cette session\b/iu;

/** The person saying the work came to an end, in English or French. */
const personClosure = words(
  "it works|works now|working now|that works|fixed|solved|resolved|got it|makes sense|understood|found it|that was it|ça marche|ca marche|ça fonctionne|résolu|corrigé|compris|c'est bon",
);

/** The agent stating a cause, a verified fix or a working setup. */
const agentClosure = words(
  "root cause|the cause (?:is|was)|confirmed|verified|is now working|works end to end|now works|fixed|resolved|la cause (?:est|était)|confirmé|vérifié|fonctionne",
);

interface Entry {
  readonly type?: unknown;
  readonly timestamp?: unknown;
  readonly message?: { readonly content?: unknown };
}

type Block = {
  readonly type?: unknown;
  readonly name?: unknown;
  readonly text?: unknown;
};

function blocks(entry: Entry): readonly Block[] {
  const content = entry.message?.content;
  return Array.isArray(content) ? (content as Block[]) : [];
}

/** The text a person typed in an entry, or undefined for a tool result or an agent entry. */
function personText(entry: Entry): string | undefined {
  if (entry.type !== "user") return undefined;
  const content = entry.message?.content;
  if (typeof content === "string") return content;
  const texts = blocks(entry)
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string);
  return texts.length === 0 ? undefined : texts.join("\n");
}

function agentText(entry: Entry): string | undefined {
  if (entry.type !== "assistant") return undefined;
  const texts = blocks(entry)
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string);
  return texts.length === 0 ? undefined : texts.join("\n");
}

function time(entry: Entry): number | undefined {
  if (typeof entry.timestamp !== "string") return undefined;
  const parsed = Date.parse(entry.timestamp);
  return Number.isNaN(parsed) ? undefined : parsed;
}

export function parseTranscript(transcript: string): Entry[] {
  return transcript.split("\n").flatMap((line): Entry[] => {
    if (line.trim() === "") return [];
    try {
      const parsed: unknown = JSON.parse(line);
      return typeof parsed === "object" && parsed !== null ? [parsed as Entry] : [];
    } catch {
      return [];
    }
  });
}

/**
 * Whether the session reached a checkpoint: since `since` (the last checkpoint, or the session's
 * start), at least 20 tool calls over at least 20 minutes, no look at the journal, no request to
 * leave this session out, and the last exchange shows closure.
 */
export function reachedCheckpoint(entries: readonly Entry[], since: number | undefined): boolean {
  if (entries.some((entry) => mutePhrase.test(personText(entry) ?? ""))) return false;
  const recent = entries.filter((entry) => {
    const at = time(entry);
    return since === undefined || (at !== undefined && at > since);
  });
  const uses = recent
    .filter((entry) => entry.type === "assistant")
    .flatMap(blocks)
    .filter((block) => block.type === "tool_use");
  if (uses.length < checkpointLimits.minimumToolCalls) return false;
  const looked = uses.some(
    (block) =>
      typeof block.name === "string" &&
      (block.name.endsWith("record_work") || block.name.endsWith("list_work")),
  );
  if (looked) return false;
  const times = recent.map(time).filter((at): at is number => at !== undefined);
  if (times.length === 0) return false;
  const minutes = (Math.max(...times) - Math.min(...times)) / 60_000;
  if (minutes < checkpointLimits.minimumMinutes) return false;
  const lastPerson = [...recent].reverse().find((entry) => personText(entry) !== undefined);
  const lastAgent = [...recent].reverse().find((entry) => agentText(entry) !== undefined);
  return (
    personClosure.test((lastPerson && personText(lastPerson)) ?? "") ||
    agentClosure.test((lastAgent && agentText(lastAgent)) ?? "")
  );
}

/** Where each session's last checkpoint time is kept, by session id. */
export interface CheckpointState {
  read(): Promise<Record<string, string>>;
  write(state: Record<string, string>): Promise<void>;
}

export function defaultCheckpointPath(environment: NodeJS.ProcessEnv = process.env): string {
  const base = environment.XDG_STATE_HOME ?? join(homedir(), ".local", "state");
  return join(base, "redakloop", "journal-checkpoints.json");
}

export function fileCheckpointState(path: string): CheckpointState {
  return {
    async read() {
      try {
        const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
        return Object.fromEntries(
          Object.entries(parsed).filter(
            (pair): pair is [string, string] => typeof pair[1] === "string",
          ),
        );
      } catch {
        return {};
      }
    },
    async write(state) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, `${JSON.stringify(state)}\n`, { mode: 0o600 });
    },
  };
}

/**
 * Decides a checkpoint for one session and, when it asks, notes the time so the session is not
 * asked again within the hour. Sessions older than a week are dropped from the state.
 */
export async function checkpointDue(
  entries: readonly Entry[],
  sessionId: string,
  state: CheckpointState,
  now: number,
): Promise<boolean> {
  const saved = await state.read();
  const last = saved[sessionId] === undefined ? undefined : Date.parse(saved[sessionId]);
  const since = last === undefined || Number.isNaN(last) ? undefined : last;
  if (since !== undefined && now - since < checkpointLimits.minimumGapMinutes * 60_000)
    return false;
  if (!reachedCheckpoint(entries, since)) return false;
  const keepAfter = now - checkpointLimits.keepDays * 24 * 60 * 60_000;
  const kept = Object.fromEntries(
    Object.entries(saved).filter(([, at]) => Date.parse(at) > keepAfter),
  );
  await state.write({ ...kept, [sessionId]: new Date(now).toISOString() });
  return true;
}

/** Whether the repository's agent instructions turn the journal hook off. */
export async function repositoryOptedOut(cwd: string | undefined): Promise<boolean> {
  if (cwd === undefined) return false;
  for (const name of ["AGENTS.md", "CLAUDE.md"]) {
    const content = await readFile(join(cwd, name), "utf8").catch(() => "");
    if (content.includes(repositoryOptOutMarker)) return true;
  }
  return false;
}
