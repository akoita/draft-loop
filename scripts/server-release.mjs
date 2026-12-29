#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";

// Notes for a server-vX.Y.Z GitHub Release (ADR 0011, D2). The infrastructure repository's
// release workflow renders them with this script once the staging smoke passes. What changed
// comes from the titles of the pull requests merged since the previous server tag, so nobody
// writes it by hand and it never carries over to the next release. `server-release.json` holds
// only the facts that outlive one release.
export const SERVER_RELEASE_FILE = "server-release.json";
const REPOSITORY_URL = "https://github.com/akoita/draft-loop";
const TAG_PATTERN = /^server-v\d+\.\d+\.\d+$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TEXT_FIELDS = ["stage", "channel"];
const NUMBER_FIELDS = ["stageIssue", "milestone"];

// The notes are public: none of these may appear in them (AGENTS.md, Data, privacy, and model rules).
const FORBIDDEN_TEXT = [
  [/draft-loop-iac/i, "the private infrastructure repository"],
  [/gserviceaccount\.com/i, "a service account"],
  [/\.run\.app\b/i, "a Cloud Run address"],
  [/\bprojects\/[a-z][a-z0-9-]+/i, "a cloud project path"],
  [/[\w.+-]+@[\w-]+\.[\w.]+/, "an email address"],
];

export class ServerReleaseError extends Error {
  constructor(message) {
    super(message);
    this.name = "ServerReleaseError";
  }
}

/** Returns the problems in a server-release.json object; an empty list means it is valid. */
export function validateServerReleaseMetadata(metadata) {
  if (metadata === null || typeof metadata !== "object" || Array.isArray(metadata)) {
    return [`${SERVER_RELEASE_FILE} must contain a JSON object`];
  }
  const problems = [];
  if (metadata.project !== "draft-loop") problems.push('project must be "draft-loop"');
  for (const field of TEXT_FIELDS) {
    if (typeof metadata[field] !== "string" || metadata[field].trim() === "") {
      problems.push(`${field} must be a non-empty string`);
    }
  }
  for (const field of NUMBER_FIELDS) {
    if (!Number.isInteger(metadata[field]) || metadata[field] < 1) {
      problems.push(`${field} must be a positive integer`);
    }
  }
  const limitations = knownLimitations(metadata);
  if (
    limitations.length === 0 ||
    limitations.some((item) => typeof item !== "string" || item.trim() === "")
  ) {
    problems.push("knownLimitations must be a list of non-empty strings");
  }
  const texts = [
    ...TEXT_FIELDS.map((field) => [field, metadata[field]]),
    ["knownLimitations", limitations.join("\n")],
  ];
  for (const [field, text] of texts) {
    if (typeof text !== "string") continue;
    for (const [pattern, label] of FORBIDDEN_TEXT) {
      if (pattern.test(text)) problems.push(`${field} names ${label}`);
    }
  }
  return problems;
}

/** The limitations as a list. A tag older than the list form holds them as one string. */
function knownLimitations({ knownLimitations: value }) {
  if (typeof value === "string") return [value];
  return Array.isArray(value) ? value : [];
}

function requireValid(metadata) {
  const problems = validateServerReleaseMetadata(metadata);
  if (problems.length > 0) throw new ServerReleaseError(problems.join("; "));
  return metadata;
}

function requireTag(tag) {
  if (!TAG_PATTERN.test(tag ?? "")) throw new ServerReleaseError(`${tag} is not server-vX.Y.Z`);
  return tag;
}

const MAINTENANCE = "Behind the scenes";
const GROUPS = ["New", "Improved", "Fixed", MAINTENANCE];
const GROUP_OF_TYPE = new Map([
  ["feat", "New"],
  ["perf", "Improved"],
  ["fix", "Fixed"],
  ...["build", "chore", "ci", "docs", "refactor", "revert", "style", "test"].map((type) => [
    type,
    MAINTENANCE,
  ]),
]);

/**
 * Reads the pull requests out of GitHub's generated "What's Changed" text. A title without a
 * known conventional-commit type counts as an improvement.
 */
export function parseChanges(generated) {
  const changes = [];
  for (const line of generated.split(/\r?\n/)) {
    const entry = /^\* (.+) by @\S+ in (https:\/\/github\.com\/\S+\/pull\/(\d+))$/.exec(line);
    if (entry === null) continue;
    const [, title, url, number] = entry;
    const typed = /^([a-z]+)(?:\([^)]*\))?!?:\s+(.+)$/.exec(title);
    const group = typed === null ? undefined : GROUP_OF_TYPE.get(typed[1]);
    const words = (group === undefined ? title : typed[2]).replace(/(?:\s+\(#\d+\))+$/, "");
    changes.push({
      group: group ?? "Improved",
      text: words.charAt(0).toUpperCase() + words.slice(1),
      number,
      url,
    });
  }
  return changes;
}

/** The release title: the hosted service, the tag, and the last merged change of the first group. */
export function serverReleaseTitle(tag, generated = "") {
  const name = `Hosted service ${requireTag(tag)}`;
  const changes = parseChanges(generated);
  if (changes.length === 0) return name;
  const visible = changes.filter(({ group }) => group !== MAINTENANCE);
  if (visible.length === 0) return `${name}: maintenance`;
  const first = GROUPS.find((name) => visible.some(({ group }) => group === name));
  const lead = visible.findLast(({ group }) => group === first);
  const others = visible.length - 1;
  const more = others === 0 ? "" : ` (and ${others} more)`;
  return `${name}: ${lead.text}${more}`;
}

function folded(summary, lines) {
  return ["<details>", `<summary>${summary}</summary>`, "", ...lines, "", "</details>", ""];
}

function renderChanges(generated) {
  const changes = parseChanges(generated);
  const lines = ["## What changed", ""];
  if (changes.length === 0) lines.push("No pull request since the previous server release.", "");
  for (const group of GROUPS) {
    const items = changes
      .filter((change) => change.group === group)
      .map(({ text, number, url }) => `- ${text} ([#${number}](${url}))`);
    if (items.length === 0) continue;
    if (group === MAINTENANCE) lines.push(...folded(`${group} (${items.length})`, items));
    else lines.push(`### ${group}`, "", ...items, "");
  }
  const comparison = /^\*\*Full Changelog\*\*: (\S+)$/m.exec(generated);
  if (comparison !== null) lines.push(`[Every commit in this release](${comparison[1]})`, "");
  return lines;
}

/**
 * The release notes: what changed first, then the release's facts. `generated` is GitHub's
 * "What's Changed" text since the previous server tag; without it the notes hold the facts only.
 */
export function renderServerReleaseNotes(metadata, { tag, commit, validationUrl, generated }) {
  requireValid(metadata);
  requireTag(tag);
  if (!/^[0-9a-f]{40}$/.test(commit ?? "")) {
    throw new ServerReleaseError(`${commit} is not a full commit sha`);
  }
  if (!(validationUrl ?? "").startsWith(`${REPOSITORY_URL}/actions/runs/`)) {
    throw new ServerReleaseError("the validation link must be a CI run of the public repository");
  }
  const lines = [
    ...(generated === undefined ? [] : renderChanges(generated)),
    "## About this release",
    "",
    `Channel: ${metadata.channel}`,
    `Source commit: ${commit}`,
    `Validation: ${validationUrl} (CI on the source commit); the synthetic smoke passed on staging.`,
    `Roadmap stage: ${metadata.stage} (${REPOSITORY_URL}/issues/${metadata.stageIssue})`,
    `Milestone: ${REPOSITORY_URL}/milestone/${metadata.milestone}`,
    "SBOM: CycloneDX JSON is attached to the release.",
    "",
    ...folded(
      "Known limitations",
      knownLimitations(metadata).map((item) => `- ${item.trim()}`),
    ),
  ];
  return lines.join("\n");
}

/** Adds the production line after the channel line; a body that already has one is unchanged. */
export function markProduction(body, date) {
  if (!DATE_PATTERN.test(date ?? "")) throw new ServerReleaseError(`${date} is not YYYY-MM-DD`);
  if (/^Production: /m.test(body)) return body;
  const lines = body.split("\n");
  const channel = lines.findIndex((line) => line.startsWith("Channel: "));
  if (channel === -1) throw new ServerReleaseError("the release notes have no Channel line");
  lines.splice(channel + 1, 0, `Production: deployed on ${date}.`);
  return lines.join("\n");
}

function parseOptions(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index];
    if (!name.startsWith("--") || args[index + 1] === undefined) {
      throw new ServerReleaseError(`expected --name value pairs, got ${name}`);
    }
    options[name.slice(2)] = args[index + 1];
  }
  return options;
}

function readMetadata(options) {
  const path = options.metadata ?? SERVER_RELEASE_FILE;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new ServerReleaseError(`cannot read ${path}: ${error.message}`);
  }
}

function readGenerated({ changes }) {
  if (changes === undefined) return undefined;
  try {
    return readFileSync(changes, "utf8");
  } catch (error) {
    throw new ServerReleaseError(`cannot read ${changes}: ${error.message}`);
  }
}

function output(text, options, stdout) {
  if (options.output) writeFileSync(options.output, text, "utf8");
  else stdout.write(text);
}

const USAGE = `Usage:
  server-release.mjs check [--metadata file]
  server-release.mjs title --tag server-vX.Y.Z [--changes file]
  server-release.mjs notes --tag server-vX.Y.Z --commit sha --validation url [--changes file] [--metadata file] [--output file]
  server-release.mjs production --body file --date YYYY-MM-DD [--output file]

--changes is GitHub's generated release notes since the previous server tag.
`;

export function main(args, { stdout = process.stdout, stderr = process.stderr } = {}) {
  const [command, ...rest] = args;
  try {
    const options = parseOptions(rest);
    if (command === "check") {
      requireValid(readMetadata(options));
      stdout.write(`${options.metadata ?? SERVER_RELEASE_FILE} is valid.\n`);
    } else if (command === "title") {
      stdout.write(`${serverReleaseTitle(options.tag, readGenerated(options))}\n`);
    } else if (command === "notes") {
      const notes = renderServerReleaseNotes(readMetadata(options), {
        tag: options.tag,
        commit: options.commit,
        validationUrl: options.validation,
        generated: readGenerated(options),
      });
      output(notes, options, stdout);
    } else if (command === "production") {
      output(markProduction(readFileSync(options.body, "utf8"), options.date), options, stdout);
    } else {
      stderr.write(USAGE);
      return 2;
    }
    return 0;
  } catch (error) {
    if (!(error instanceof ServerReleaseError)) throw error;
    stderr.write(`server-release: ${error.message}\n`);
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
