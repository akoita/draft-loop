import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  agentTokenLabel,
  isAgentToken,
  issueAgentToken,
  readIntakeEnabled,
  saveAgentToken,
} from "./agent-token.js";
import { defaultServerUrl, defaultServerWorkspace } from "./client.js";
import { codexTrustLine, mergeCodexHooks } from "./codex-hook.js";
import { logSessionSkill } from "./log-session-skill.js";
import { addProjectSkill } from "./projects.js";

/**
 * `redakloop-mcp init` (#2025): sets up the work journal in one project for one host. It writes the
 * MCP server entry, a short instructions snippet, the `/log-work` skill and, for Claude Code on
 * request, an advisory Stop hook. Every file holds only names: no token and no path of this
 * machine is written. Existing files are merged, never replaced. With the owner token in its
 * environment, `init` also asks the server for an agent token and saves it outside the project
 * (#2160), so the agent never holds the owner token.
 */

export const initHosts = ["claude-code", "codex", "generic"] as const;
export type InitHost = (typeof initHosts)[number];

export interface InitOptions {
  readonly host: InitHost;
  /** The command that starts the MCP server; `redakloop-mcp` once it is on the PATH. */
  readonly command: string;
  /** Claude Code only: the advisory Stop hook. */
  readonly hook: boolean;
  /**
   * Codex only (#3311): write the rule and the skills for every project, under the home folder
   * (`~/.codex/AGENTS.md` and `~/.agents/skills`), instead of into the current project. The server
   * entry stays the one the person copied from Settings, so no second server is added.
   */
  readonly user?: boolean;
}

export interface PlannedFile {
  readonly path: string;
  readonly content: string;
  /** What `init` does to the file, for its report. */
  readonly change: "created" | "updated" | "unchanged";
}

export const snippetStart = "<!-- draftloop:work-journal -->";
export const snippetEnd = "<!-- /draftloop:work-journal -->";

/** The lines the project's agent instructions get. */
export const instructionsSnippet = [
  snippetStart,
  "## Redakloop work journal",
  "",
  "- When work a hiring manager would ask about is resolved or understood, with or without a pull request, call `record_work` once per topic: shipped, a fix verified, a root cause confirmed, a setup working end to end, or a decision written down. Skip chores, open work and work the candidate only watched.",
  "- Set `outcome`, and `verified_by` in one sentence unless it shipped; set `dedupe_key` to `topic:<repository>/<short-slug>`.",
  "- Write the summary in plain words: the problem, what the candidate decided or did, and the outcome or scale; library names go in `technologies`.",
  "- Call `list_work` first so the same work is not recorded twice, and use `amends` to grow a pending note on the same topic. For merged work in a repository it names under `repositories_read`, record only what the repository cannot show: the candidate's reasons, own part or a measured result.",
  "- Never include keys, tokens, passwords, customer or personal data, private document text, host names, IP addresses, cloud resource names or log lines; set `visibility` to `private` unless the repository is public.",
  '- State the candidate\'s role as it was; the candidate reviews every note in Redakloop. "Journal this" runs `/log-session`.',
  snippetEnd,
].join("\n");

export const logWorkSkill = `---
name: log-work
description: Record notable work merged in a date range into the Redakloop work journal, for the candidate's review.
---

# Log notable work

Use this when the candidate asks to log work, optionally with a date range such as "since 2026-10-01" or "last week". Without a range, use the last 14 days.

1. List what was merged in the range from the local git history, on the default branch:

   \`\`\`text
   git log --first-parent --since=<from> --until=<to> --date=short --pretty="%h %ad %s"
   \`\`\`

2. Group the commits into pieces of work: one piece per user-visible feature, integration or migration. A small unrelated change gets its own piece or none; never fold it into a bigger one.
3. Keep only notable work, by the rule in \`draftloop://work-journal/guide\`: shipped features, integrations, migrations, adopted technologies and measured improvements. Drop typo fixes, formatting, dependency bumps and refactors without an outcome.
4. Call \`list_work\` for the project, and skip work that is already recorded. If it names this repository under \`repositories_read\`, Redakloop reads the merged changes itself: keep a piece only when the candidate can add their reasons, own part or a measured result, and record that instead of the changes. Ask them once which pieces that is true for.
5. Call \`record_work\` once per remaining piece, with the commit or pull request links as https links. Write the summary as career evidence, in plain words: the problem, what the candidate decided or did, and the outcome or scale. Library names go in \`technologies\`, not the summary. Ask the candidate when their role or the project's visibility is unclear.
6. Say what you recorded and what you skipped. The notes wait for the candidate's review in Redakloop.

Never include keys, tokens, passwords, customer or personal data, or private document text.
`;

/** The hook command; `redakloop-mcp hook stop` reads the turn and prints at most one line. */
function hookCommand(command: string): string {
  return `${command} hook stop`;
}

// No token: the server reads the agent token `init` saved (#2160).
const serverEnvironment = {
  DRAFT_LOOP_SERVER_URL: "${DRAFT_LOOP_SERVER_URL:-http://127.0.0.1:8080}",
};

function splitCommand(command: string): { readonly command: string; readonly args: string[] } {
  const [head = "redakloop-mcp", ...args] = command.trim().split(/\s+/u);
  return { command: head, args };
}

type Json = Record<string, unknown>;

function parseJson(path: string, text: string | undefined): Json {
  if (text === undefined || text.trim() === "") return {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Json;
    }
  } catch {
    // Reported below.
  }
  throw new Error(`${path} is not a JSON object; fix it or move it aside, then run init again.`);
}

function object(value: unknown): Json {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : {};
}

function mergeMcpJson(text: string | undefined, options: InitOptions): string {
  const current = parseJson(".mcp.json", text);
  // The server's name before the rename to Redakloop (#3299); init replaces that entry.
  const { draftloop: _previous, ...servers } = object(current.mcpServers);
  return `${JSON.stringify(
    {
      ...current,
      mcpServers: {
        ...servers,
        redakloop: { ...splitCommand(options.command), env: serverEnvironment },
      },
    },
    null,
    2,
  )}\n`;
}

function mergeClaudeSettings(text: string | undefined, options: InitOptions): string {
  const current = parseJson(".claude/settings.json", text);
  const hooks = object(current.hooks);
  const command = hookCommand(options.command);
  // Drops the hook the command wrote under its name before the rename to Redakloop (#3299).
  const stop = (Array.isArray(hooks.Stop) ? (hooks.Stop as unknown[]) : []).filter(
    (entry) => !JSON.stringify(entry).includes("draftloop-mcp hook stop"),
  );
  const present = JSON.stringify(stop).includes(JSON.stringify(command));
  const entry = { hooks: [{ type: "command", command }] };
  return `${JSON.stringify(
    { ...current, hooks: { ...hooks, Stop: present ? stop : [...stop, entry] } },
    null,
    2,
  )}\n`;
}

const codexStart = "# draftloop:work-journal";
const codexEnd = "# /draftloop:work-journal";

function tomlString(value: string): string {
  return JSON.stringify(value);
}

function codexBlock(options: InitOptions): string {
  const { command, args } = splitCommand(options.command);
  return [
    codexStart,
    "[mcp_servers.redakloop]",
    `command = ${tomlString(command)}`,
    `args = [${args.map(tomlString).join(", ")}]`,
    'env_vars = ["DRAFT_LOOP_SERVER_URL", "XDG_CONFIG_HOME"]',
    codexEnd,
  ].join("\n");
}

/** Replaces the marked block, or appends it after a blank line. */
function withBlock(text: string | undefined, start: string, end: string, block: string): string {
  const current = text ?? "";
  const from = current.indexOf(start);
  const to = current.indexOf(end);
  if (from !== -1 && to > from) {
    return `${current.slice(0, from)}${block}${current.slice(to + end.length)}`;
  }
  const separator = current === "" ? "" : current.endsWith("\n") ? "\n" : "\n\n";
  return `${current}${separator}${block}\n`;
}

/** Codex's Stop hook (#3452), merged into the hooks it already has. */
function codexHooksFile(
  options: InitOptions,
  read: (path: string) => string | undefined,
): { path: string; content: string } {
  const path = ".codex/hooks.json";
  const merged = mergeCodexHooks(parseJson(path, read(path)), options.command);
  return { path, content: `${JSON.stringify(merged, null, 2)}\n` };
}

/** The files `init` writes for a host, merged into what the project already holds. */
export function planInit(
  options: InitOptions,
  read: (path: string) => string | undefined,
): PlannedFile[] {
  const files: { path: string; content: string }[] = [];
  if (options.user === true) {
    const path = ".codex/AGENTS.md";
    files.push({
      path,
      content: withBlock(read(path), snippetStart, snippetEnd, instructionsSnippet),
    });
    files.push({ path: ".agents/skills/log-work/SKILL.md", content: logWorkSkill });
    files.push({ path: ".agents/skills/log-session/SKILL.md", content: logSessionSkill });
    files.push({ path: ".agents/skills/add-project/SKILL.md", content: addProjectSkill });
    files.push(codexHooksFile(options, read));
    return withChanges(files, read);
  }
  const instructions = options.host === "claude-code" ? "CLAUDE.md" : "AGENTS.md";
  if (options.host === "claude-code" || options.host === "generic") {
    files.push({ path: ".mcp.json", content: mergeMcpJson(read(".mcp.json"), options) });
  }
  if (options.host === "codex") {
    const path = ".codex/config.toml";
    files.push({ path, content: withBlock(read(path), codexStart, codexEnd, codexBlock(options)) });
    files.push(codexHooksFile(options, read));
  }
  files.push({
    path: instructions,
    content: withBlock(read(instructions), snippetStart, snippetEnd, instructionsSnippet),
  });
  const skillFolder = options.host === "claude-code" ? ".claude/skills" : ".agents/skills";
  files.push({ path: `${skillFolder}/log-work/SKILL.md`, content: logWorkSkill });
  files.push({ path: `${skillFolder}/log-session/SKILL.md`, content: logSessionSkill });
  files.push({ path: `${skillFolder}/add-project/SKILL.md`, content: addProjectSkill });
  if (options.host === "claude-code" && options.hook) {
    const path = ".claude/settings.json";
    files.push({ path, content: mergeClaudeSettings(read(path), options) });
  }
  return withChanges(files, read);
}

function withChanges(
  files: readonly { path: string; content: string }[],
  read: (path: string) => string | undefined,
): PlannedFile[] {
  return files.map((file) => {
    const before = read(file.path);
    return {
      ...file,
      change: before === undefined ? "created" : before === file.content ? "unchanged" : "updated",
    };
  });
}

/** The scopes `init --scope` accepts (ADR 0011 D17); the server checks them again. */
export const initScopes = ["journal", "applications:read", "jobs:write", "drafts:read"] as const;

/** The scopes a token gets without --scope: what the plugin uses, never drafts:read (#2569). */
export const initDefaultScopes: readonly string[] = ["journal", "applications:read", "jobs:write"];

export const initUsage = `Usage: redakloop-mcp init --host claude-code|codex|generic [--hook] [--command <command>] [--scope <scope>]... [--no-token] [--dry-run]
       redakloop-mcp init --host codex --user [--dry-run]

Sets up Redakloop in the current project. With the owner token in DRAFT_LOOP_SERVER_TOKEN, it
also issues an agent token and saves it outside the project; --no-token skips that. The token
gets ${initDefaultScopes.join(", ")} unless --scope names scopes from: ${initScopes.join(", ")}.
It always keeps the work journal, which the skill and hook need; drafts:read, which lets the
agent read exported CVs and saved drafts, is only given when named.

With --user, Codex gets the work journal rule in ~/.codex/AGENTS.md, the skills in
~/.agents/skills and the Stop hook in ~/.codex/hooks.json for every project; it issues no token
and leaves ~/.codex/config.toml alone. Codex runs the hook once you trust it with /hooks.`;

export interface InitArguments extends InitOptions {
  readonly dryRun: boolean;
  /** Issue and save an agent token; on unless `--no-token`. */
  readonly token?: boolean;
  /** The token's scopes: every plugin scope, or the work journal and each `--scope` given. */
  readonly scopes?: readonly string[];
}

/** What `init` needs to issue an agent token: its environment and where to save the token. */
export interface AgentTokenSetup {
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly tokenPath: string;
  readonly fetch?: typeof fetch;
}

/** The `init` arguments, or why they cannot be used. */
export function parseInitArguments(argv: readonly string[]): InitArguments | { problem: string } {
  let host: string | undefined;
  let command = "redakloop-mcp";
  let hook = false;
  let user = false;
  let dryRun = false;
  let token = true;
  const scopes: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--host") host = argv[++index];
    else if (argument === "--command") command = argv[++index] ?? "";
    else if (argument === "--hook") hook = true;
    else if (argument === "--user") user = true;
    else if (argument === "--dry-run") dryRun = true;
    else if (argument === "--no-token") token = false;
    else if (argument === "--scope") {
      const scope = argv[++index] ?? "";
      if (!(initScopes as readonly string[]).includes(scope)) {
        return { problem: `Unknown scope ${scope}; use one of ${initScopes.join(", ")}.` };
      }
      if (!scopes.includes(scope)) scopes.push(scope);
    } else return { problem: `Unknown argument ${argument}.\n\n${initUsage}` };
  }
  if (!initHosts.includes(host as InitHost)) return { problem: initUsage };
  if (command.trim() === "") return { problem: "--command needs a command." };
  if (hook && host !== "claude-code") {
    return { problem: "--hook is for Claude Code only; other hosts get the skill and snippet." };
  }
  if (user && host !== "codex") {
    return { problem: "--user is for Codex only; Claude Code gets the same through the plugin." };
  }
  return {
    host: host as InitHost,
    command,
    hook,
    ...(user ? { user } : {}),
    dryRun,
    // The rule for every project needs no new token: the server entry already holds one.
    token: user ? false : token,
    // Without --scope the token can do all the plugin offers (#2534); the skill and the hook init
    // writes use the journal, so a token it issues always keeps it.
    scopes:
      scopes.length === 0
        ? [...initDefaultScopes]
        : scopes.includes("journal")
          ? scopes
          : ["journal", ...scopes],
  };
}

const intakeLine = 'Then turn on "Accept notes from agents" under Agents in Settings.';

/** Issues and saves the agent token, or says why not, and whether intake is already on. */
async function setUpAgentToken(
  root: string,
  options: InitArguments,
  setup: AgentTokenSetup,
): Promise<{ readonly lines: string[]; readonly intakeOn?: boolean }> {
  const ownerToken = setup.environment.DRAFT_LOOP_SERVER_TOKEN?.trim();
  const ask =
    "set DRAFT_LOOP_SERVER_TOKEN to the owner token `draft-loop-server token` prints and run init again.";
  if (ownerToken === undefined || ownerToken === "") {
    return { lines: [`No agent token issued: ${ask}`] };
  }
  if (isAgentToken(ownerToken)) {
    return {
      lines: [`No agent token issued: DRAFT_LOOP_SERVER_TOKEN holds an agent token; ${ask}`],
    };
  }
  if (options.dryRun)
    return { lines: [`would issue: an agent token, saved to ${setup.tokenPath}`] };
  const server = {
    baseUrl: setup.environment.DRAFT_LOOP_SERVER_URL ?? defaultServerUrl,
    workspaceId: setup.environment.DRAFT_LOOP_SERVER_WORKSPACE ?? defaultServerWorkspace,
    ownerToken,
    ...(setup.fetch === undefined ? {} : { fetch: setup.fetch }),
  };
  try {
    const issued = await issueAgentToken({
      ...server,
      label: agentTokenLabel(options.host, root),
      scopes: options.scopes,
    });
    const reach =
      options.scopes === undefined ? "the work journal" : `the scopes ${options.scopes.join(", ")}`;
    await saveAgentToken(setup.tokenPath, issued.token);
    const intakeOn = await readIntakeEnabled(server);
    return {
      lines: [
        `issued: agent token ${issued.id}, saved to ${setup.tokenPath}`,
        `The agent sends that token, which reaches only ${reach}; keep the owner token out of its environment.`,
      ],
      ...(intakeOn === undefined ? {} : { intakeOn }),
    };
  } catch (error) {
    return {
      lines: [`No agent token issued: ${error instanceof Error ? error.message : String(error)}`],
    };
  }
}

/** Plans and writes the files under `root`; returns one report line per file. */
export async function runInit(
  root: string,
  options: InitArguments,
  setup?: AgentTokenSetup,
): Promise<string[]> {
  const existing = new Map<string, string | undefined>();
  const paths = [
    ".mcp.json",
    ".codex/config.toml",
    "CLAUDE.md",
    "AGENTS.md",
    ".claude/skills/log-work/SKILL.md",
    ".agents/skills/log-work/SKILL.md",
    ".claude/skills/log-session/SKILL.md",
    ".agents/skills/log-session/SKILL.md",
    ".codex/hooks.json",
    ".claude/skills/add-project/SKILL.md",
    ".agents/skills/add-project/SKILL.md",
    ".claude/settings.json",
    ".codex/AGENTS.md",
  ];
  for (const path of paths) {
    existing.set(path, await readFile(join(root, path), "utf8").catch(() => undefined));
  }
  const planned = planInit(options, (path) => existing.get(path));
  if (!options.dryRun) {
    for (const file of planned) {
      if (file.change === "unchanged") continue;
      await mkdir(dirname(join(root, file.path)), { recursive: true });
      await writeFile(join(root, file.path), file.content);
    }
  }
  const token =
    options.token === false || setup === undefined
      ? { lines: [] }
      : await setUpAgentToken(root, options, setup);
  return [
    ...planned.map(
      (file) => `${options.dryRun ? `would be ${file.change}` : file.change}: ${file.path}`,
    ),
    ...token.lines,
    ...(options.host === "codex" ? [codexTrustLine] : []),
    // Only when the server did not say the switch is already on (#2170).
    ...(token.intakeOn === true ? [] : [intakeLine]),
  ];
}
