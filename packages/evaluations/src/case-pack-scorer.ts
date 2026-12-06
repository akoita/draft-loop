/*
 * Case packs for CV quality (#3475). A case pack freezes what one application is judged
 * against: the evidence version the draft must come from, the accomplishments a strong CV
 * states, the requirements it should meet, and the candidate's dated roles. The scorer reads a
 * draft's Markdown (as Run details exports it) and returns counts only, never draft text, so
 * the counts can go in an issue while real packs and drafts stay private.
 *
 * Matching is by phrase groups: an item counts as stated when every phrase of one of its
 * alternatives appears in the draft, ignoring case, accents and punctuation. That is a proxy
 * for meaning; a person still reads the misses before a result is trusted.
 */

export interface CasePackItem {
  readonly id: string;
  /** Alternatives: the item is stated when all phrases of any one alternative appear. */
  readonly anyOf: readonly (readonly string[])[];
}

export interface CasePackRole {
  readonly id: string;
  /** Found in the draft by this name. */
  readonly employer: string;
  /** `YYYY` or `YYYY-MM`. */
  readonly start: string;
  /** `YYYY`, `YYYY-MM` or `present`. */
  readonly end: string;
}

export interface CasePack {
  readonly version: 1;
  readonly id: string;
  /** The evidence version the draft must be built from, such as a source checksum. */
  readonly evidenceVersion: string;
  readonly accomplishments: readonly CasePackItem[];
  readonly requirements: readonly CasePackItem[];
  readonly roles: readonly CasePackRole[];
}

const isoMonth = /^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/u;

function invalid(path: string): never {
  throw new Error(`Invalid case pack at ${path}.`);
}

function text(value: unknown, path: string): string {
  return typeof value === "string" && value.trim() !== "" ? value : invalid(path);
}

function list(value: unknown, path: string): readonly unknown[] {
  return Array.isArray(value) ? value : invalid(path);
}

function record(value: unknown, path: string): Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : invalid(path);
}

function items(value: unknown, path: string): readonly CasePackItem[] {
  return list(value, path).map((entry, index) => {
    const item = record(entry, `${path}[${index}]`);
    const anyOf = list(item.anyOf, `${path}[${index}].anyOf`).map((group, groupIndex) => {
      const phrases = list(group, `${path}[${index}].anyOf[${groupIndex}]`).map((phrase, at) =>
        text(phrase, `${path}[${index}].anyOf[${groupIndex}][${at}]`),
      );
      return phrases.length > 0 ? phrases : invalid(`${path}[${index}].anyOf[${groupIndex}]`);
    });
    if (anyOf.length === 0) invalid(`${path}[${index}].anyOf`);
    return { id: text(item.id, `${path}[${index}].id`), anyOf };
  });
}

/** Parse a case pack read from JSON, failing with the path of the first invalid field. */
export function parseCasePack(value: unknown): CasePack {
  const pack = record(value, "$");
  if (pack.version !== 1) invalid("$.version");
  const accomplishments = items(pack.accomplishments, "$.accomplishments");
  if (accomplishments.length === 0) invalid("$.accomplishments");
  return {
    version: 1,
    id: text(pack.id, "$.id"),
    evidenceVersion: text(pack.evidenceVersion, "$.evidenceVersion"),
    accomplishments,
    requirements: items(pack.requirements, "$.requirements"),
    roles: list(pack.roles, "$.roles").map((entry, index) => {
      const role = record(entry, `$.roles[${index}]`);
      const start = text(role.start, `$.roles[${index}].start`);
      const end = text(role.end, `$.roles[${index}].end`);
      if (!isoMonth.test(start)) invalid(`$.roles[${index}].start`);
      if (end !== "present" && !isoMonth.test(end)) invalid(`$.roles[${index}].end`);
      return {
        id: text(role.id, `$.roles[${index}].id`),
        employer: text(role.employer, `$.roles[${index}].employer`),
        start,
        end,
      };
    }),
  };
}

export interface CasePackScore {
  readonly caseId: string;
  readonly evidenceVersion: string;
  readonly accomplishments: { readonly stated: number; readonly total: number };
  readonly requirements: { readonly met: number; readonly total: number };
  readonly roles: {
    readonly present: number;
    readonly total: number;
    /** Present roles listed out of end-date order, newest first. */
    readonly outOfOrder: number;
  };
  readonly bullets: { readonly total: number; readonly openingMidSentence: number };
  /** Blocking findings in the latest round, when a findings report is given. */
  readonly blockingFindings: number | null;
  /** Ids only, so a person can read the misses in the private draft. */
  readonly missed: {
    readonly accomplishments: readonly string[];
    readonly requirements: readonly string[];
    readonly roles: readonly string[];
  };
}

function normalize(text: string): string {
  return ` ${text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("en-US")
    .replace(/[^\p{L}\p{N}%$€£+#.]+/gu, " ")
    .replace(/\.(?!\d)/gu, " ")
    .replace(/ +/gu, " ")
    .trim()} `;
}

function states(blocks: readonly string[], item: CasePackItem): boolean {
  return item.anyOf.some((group) =>
    blocks.some((block) =>
      group.every((phrase) => block.includes(` ${normalize(phrase).trim()} `)),
    ),
  );
}

/** Sections that list skills or credentials: a name there is not an accomplishment stated. */
const listSection =
  /skill|certif|language|education|training|course|formation|compétence|competence|langue/iu;

function isHeading(line: string): boolean {
  if (line.startsWith("#")) return true;
  const letters = line.replace(/[^\p{L}]/gu, "");
  return letters.length >= 3 && line.length <= 60 && letters === letters.toLocaleUpperCase("en-US");
}

/**
 * Split a draft into blocks: a heading, a bullet or a blank line starts a new one, and a wrapped
 * line continues the block above it. Blocks under a skills or credentials heading are left out,
 * so an accomplishment counts only when one block of the CV's body states all of its phrases.
 */
function accomplishmentBlocks(markdown: string): readonly string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  let listed = false;
  const close = (): void => {
    if (current.length > 0 && !listed) blocks.push(normalize(current.join(" ")));
    current = [];
  };
  for (const raw of markdown.split("\n")) {
    const line = raw.trim();
    if (line === "") {
      close();
    } else if (isHeading(line)) {
      close();
      listed = listSection.test(line);
    } else {
      if (bulletText(line) !== undefined) close();
      current.push(line);
    }
  }
  close();
  return blocks;
}

function endKey(end: string): number {
  if (end === "present") return Number.POSITIVE_INFINITY;
  const [year = "0", month = "12"] = end.split("-");
  return Number(year) * 100 + Number(month);
}

function bulletText(line: string): string | undefined {
  const trimmed = line.trimStart();
  if (!/^[-*•]\s/u.test(trimmed)) return undefined;
  const text = trimmed.slice(1).trim();
  return text === "" ? undefined : text;
}

function bulletLines(markdown: string): readonly string[] {
  return markdown
    .split("\n")
    .map(bulletText)
    .filter((line): line is string => line !== undefined);
}

/** Count findings with severity `error` in the latest round that has findings. */
function latestBlocking(report: unknown): number | null {
  if (typeof report !== "object" || report === null) return null;
  const rounds = (report as { readonly rounds?: unknown }).rounds;
  const findings = (report as { readonly findings?: unknown }).findings;
  if (!Array.isArray(rounds) || !Array.isArray(findings)) return null;
  const withFindings = rounds
    .filter((round): round is { number: number; findings: number } => {
      return typeof round?.number === "number" && typeof round?.findings === "number";
    })
    .filter((round) => round.findings > 0)
    .map((round) => round.number);
  const latest = Math.max(...withFindings);
  if (!Number.isFinite(latest)) return 0;
  return findings.filter(
    (finding) =>
      typeof finding === "object" &&
      finding !== null &&
      (finding as { round?: unknown }).round === latest &&
      (finding as { severity?: unknown }).severity === "error",
  ).length;
}

/**
 * Where a role starts: the first line naming the employer next to a year, such as its heading,
 * else the employer's first mention. A summary that names an employer does not move its role.
 */
function roleAt(lowered: string, lines: readonly string[], employer: string): number {
  const name = employer.toLocaleLowerCase("en-US");
  let offset = 0;
  for (const line of lines) {
    if (line.includes(name) && /\b(?:19|20)\d{2}\b/u.test(line)) return offset + line.indexOf(name);
    offset += line.length + 1;
  }
  return lowered.indexOf(name);
}

export function scoreCasePackDraft(input: {
  readonly pack: CasePack;
  readonly draftMarkdown: string;
  readonly findingsReport?: unknown;
}): CasePackScore {
  const { pack } = input;
  const draft = [normalize(input.draftMarkdown)];
  const body = accomplishmentBlocks(input.draftMarkdown);
  const missedAccomplishments = pack.accomplishments
    .filter((item) => !states(body, item))
    .map(({ id }) => id);
  const missedRequirements = pack.requirements
    .filter((item) => !states(draft, item))
    .map(({ id }) => id);

  const lowered = input.draftMarkdown.toLocaleLowerCase("en-US");
  const lines = lowered.split("\n");
  const placed = pack.roles.map((role) => ({ role, at: roleAt(lowered, lines, role.employer) }));
  const present = placed.filter(({ at }) => at >= 0).sort((left, right) => left.at - right.at);
  let outOfOrder = 0;
  for (let index = 1; index < present.length; index += 1) {
    const above = present.at(index - 1);
    const role = present.at(index);
    if (above !== undefined && role !== undefined && endKey(role.role.end) > endKey(above.role.end))
      outOfOrder += 1;
  }

  const bullets = bulletLines(input.draftMarkdown);
  return {
    caseId: pack.id,
    evidenceVersion: pack.evidenceVersion,
    accomplishments: {
      stated: pack.accomplishments.length - missedAccomplishments.length,
      total: pack.accomplishments.length,
    },
    requirements: {
      met: pack.requirements.length - missedRequirements.length,
      total: pack.requirements.length,
    },
    roles: { present: present.length, total: pack.roles.length, outOfOrder },
    bullets: {
      total: bullets.length,
      openingMidSentence: bullets.filter((line) => /^[*_"'(]*\p{Ll}/u.test(line)).length,
    },
    blockingFindings:
      input.findingsReport === undefined ? null : latestBlocking(input.findingsReport),
    missed: {
      accomplishments: missedAccomplishments,
      requirements: missedRequirements,
      roles: placed.filter(({ at }) => at < 0).map(({ role }) => role.id),
    },
  };
}
