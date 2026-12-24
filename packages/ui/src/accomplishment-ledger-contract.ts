/**
 * Bridge contract for the accomplishment ledger on the career profile (#3526): read the newest
 * ledger of a profile and queue a build of its newest reviewed version. Only what the screen
 * shows crosses: each field's value and, when quoted, the evidence's words; source versions and
 * inference bases stay on the server. Hosts without a ledger leave these capabilities out.
 */

export const ledgerParts = ["owned", "led", "contributed"] as const;
export type LedgerPart = (typeof ledgerParts)[number];
export const ledgerStrengths = ["measured-outcome", "stated-outcome", "activity-only"] as const;
export type LedgerStrength = (typeof ledgerStrengths)[number];
export const ledgerPatternKinds = ["through-line", "progression"] as const;
export type LedgerPatternKind = (typeof ledgerPatternKinds)[number];

export const ledgerUsageLevels = ["cv", "interview-only", "never-say"] as const;
export type LedgerUsageLevel = (typeof ledgerUsageLevels)[number];
export const ledgerCorrectableFields = ["action", "scale", "outcome", "consequence"] as const;
export type LedgerCorrectableField = (typeof ledgerCorrectableFields)[number];

/**
 * One field: quoted fields carry the evidence's words, `stated` ones are the candidate's own
 * correction, and a field with neither is inferred.
 */
export interface LedgerFieldView<Value extends string = string> {
  readonly value: Value;
  readonly quote?: string | undefined;
  readonly stated?: true | undefined;
}

/** The candidate's review of an entry: marked wrong, and where it may be used. */
export interface LedgerReviewView {
  readonly wrong: boolean;
  readonly usage?: LedgerUsageLevel | undefined;
}

export type LedgerCorrectionInput =
  | {
      readonly kind: "correct";
      readonly entryId: string;
      readonly field: LedgerCorrectableField;
      readonly value: string;
    }
  | { readonly kind: "part"; readonly entryId: string; readonly part: LedgerPart }
  | { readonly kind: "wrong"; readonly entryId: string; readonly wrong: boolean }
  | {
      readonly kind: "usage";
      readonly entryId: string;
      readonly usage: LedgerUsageLevel | null;
    };

export interface LedgerCorrectInput extends LedgerInput {
  readonly baseVersion: number;
  readonly corrections: readonly LedgerCorrectionInput[];
}

export interface LedgerEntryView {
  readonly id: string;
  readonly subjectId: string;
  readonly roleFactIds: readonly string[];
  readonly action: LedgerFieldView;
  readonly part: LedgerFieldView<LedgerPart>;
  readonly scale?: LedgerFieldView | undefined;
  readonly outcome?: LedgerFieldView | undefined;
  readonly consequence?: LedgerFieldView | undefined;
  readonly skills: readonly LedgerFieldView[];
  readonly strength: LedgerStrength;
  readonly review?: LedgerReviewView | undefined;
  /** True when a fuller entry of the same role or project says the same (#4058). */
  readonly repeated?: true | undefined;
}

export interface LedgerPatternView {
  readonly id: string;
  readonly kind: LedgerPatternKind;
  readonly text: string;
  readonly entryIds: readonly string[];
}

export type LedgerBuildView =
  | { readonly status: "pending" }
  | { readonly status: "done"; readonly outcome: string }
  | { readonly status: "failed" };

export interface LedgerScreenView {
  /** The stored ledger; absent while the first build waits or after it failed. */
  readonly ledger?:
    | {
        readonly version: number;
        readonly profileVersion: number;
        readonly createdAt: string;
        readonly entries: readonly LedgerEntryView[];
        readonly patterns: readonly LedgerPatternView[];
      }
    | undefined;
  /** True when the profile was reviewed again after the ledger was built. */
  readonly stale: boolean;
  readonly reviewedVersion?: number | undefined;
  readonly build?: LedgerBuildView | undefined;
}

export interface LedgerInput {
  readonly workspaceId: string;
  readonly profileId: string;
  /** On a build: look for accomplishments the existing list misses, keeping its entries. */
  readonly extend?: true;
}

/** A contradiction check: the groups of entry ids already asked about are not returned again. */
export interface LedgerContradictionsInput {
  readonly workspaceId: string;
  readonly profileId: string;
  readonly asked?: readonly (readonly string[])[] | undefined;
  /** An entry id: only groups that hold this entry are looked for. */
  readonly focus?: string | undefined;
}

/** The most already-asked groups one check sends: the newest ones. */
export const maximumAskedLedgerGroups = 200;

export function validateLedgerContradictionsInput(
  value: unknown,
): LedgerContradictionsInput | undefined {
  const raw = record(value);
  if (raw === undefined || !onlyKeys(raw, ["workspaceId", "profileId", "asked", "focus"])) {
    return undefined;
  }
  const located = validateLedgerInput({ workspaceId: raw.workspaceId, profileId: raw.profileId });
  if (located === undefined) return undefined;
  const focus = raw.focus === undefined ? undefined : identifier(raw.focus);
  if (raw.focus !== undefined && focus === undefined) return undefined;
  const scope = { ...located, ...(focus === undefined ? {} : { focus }) };
  if (raw.asked === undefined) return scope;
  if (!Array.isArray(raw.asked) || raw.asked.length > maximumAskedLedgerGroups) return undefined;
  const asked: string[][] = [];
  for (const group of raw.asked) {
    if (!Array.isArray(group) || group.length < 2 || group.length > 12) return undefined;
    const ids = group.map(identifier);
    if (ids.some((id) => id === undefined)) return undefined;
    asked.push(ids as string[]);
  }
  return { ...scope, asked };
}

export interface LedgerResult {
  readonly workspaceId: string;
  readonly profileId: string;
  /** Null when the profile has neither a ledger nor a build. */
  readonly view: LedgerScreenView | null;
}

type Raw = Readonly<Record<string, unknown>>;

const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9._:/+@-]{0,159}$/u;
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/u;
const outcomePattern = /^[a-z][a-z-]{0,39}$/u;
// The same bound as the stored ledger (`maximumAccomplishmentLedgerEntries` in the schemas).
const maximumEntries = 1_000;
const maximumPatterns = 40;
const maximumSkills = 12;
const maximumIds = 20;
const maximumText = 1_000;
const maximumCorrections = 50;

function record(value: unknown): Raw | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Raw)
    : undefined;
}

function onlyKeys(value: Raw, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function identifier(value: unknown): string | undefined {
  return typeof value === "string" && identifierPattern.test(value) ? value : undefined;
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= maximumText ? trimmed : undefined;
}

function positive(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 ? value : undefined;
}

function oneOf<Value extends string>(values: readonly Value[], value: unknown): Value | undefined {
  return typeof value === "string" && (values as readonly string[]).includes(value)
    ? (value as Value)
    : undefined;
}

function identifiers(value: unknown, minimum: number): string[] | undefined {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximumIds)
    return undefined;
  const ids = value.map(identifier);
  return ids.every((id) => id !== undefined) ? (ids as string[]) : undefined;
}

function field<Value extends string>(
  value: unknown,
  read: (raw: unknown) => Value | undefined,
): LedgerFieldView<Value> | undefined {
  const raw = record(value);
  if (raw === undefined || !onlyKeys(raw, ["value", "quote", "stated"])) return undefined;
  const fieldValue = read(raw.value);
  const quote = raw.quote === undefined ? undefined : text(raw.quote);
  if (fieldValue === undefined || (raw.quote !== undefined && quote === undefined)) {
    return undefined;
  }
  if (raw.stated !== undefined && (raw.stated !== true || quote !== undefined)) return undefined;
  if (raw.stated === true) return { value: fieldValue, stated: true };
  return quote === undefined ? { value: fieldValue } : { value: fieldValue, quote };
}

/** An optional text field: absent stays absent, a malformed one is null. */
function optionalField(value: unknown): LedgerFieldView | undefined | null {
  if (value === undefined) return undefined;
  return field(value, text) ?? null;
}

function normalizeReview(value: unknown): LedgerReviewView | undefined | null {
  if (value === undefined) return undefined;
  const raw = record(value);
  if (raw === undefined || !onlyKeys(raw, ["wrong", "usage"]) || typeof raw.wrong !== "boolean") {
    return null;
  }
  if (raw.usage === undefined) return { wrong: raw.wrong };
  const usage = oneOf(ledgerUsageLevels, raw.usage);
  return usage === undefined ? null : { wrong: raw.wrong, usage };
}

function normalizeEntry(value: unknown): LedgerEntryView | undefined {
  const raw = record(value);
  const keys = [
    "id",
    "subjectId",
    "roleFactIds",
    "action",
    "part",
    "scale",
    "outcome",
    "consequence",
    "skills",
    "strength",
    "review",
    "repeated",
  ];
  if (raw === undefined || !onlyKeys(raw, keys)) return undefined;
  const id = identifier(raw.id);
  const subjectId = identifier(raw.subjectId);
  const roleFactIds = identifiers(raw.roleFactIds, 1);
  const action = field(raw.action, text);
  const part = field(raw.part, (part) => oneOf(ledgerParts, part));
  const scale = optionalField(raw.scale);
  const outcome = optionalField(raw.outcome);
  const consequence = optionalField(raw.consequence);
  const strength = oneOf(ledgerStrengths, raw.strength);
  const review = normalizeReview(raw.review);
  if (!Array.isArray(raw.skills) || raw.skills.length > maximumSkills) return undefined;
  const skills = raw.skills.map((skill) => field(skill, text));
  if (
    id === undefined ||
    subjectId === undefined ||
    roleFactIds === undefined ||
    action === undefined ||
    part === undefined ||
    scale === null ||
    outcome === null ||
    consequence === null ||
    strength === undefined ||
    review === null ||
    (raw.repeated !== undefined && raw.repeated !== true) ||
    skills.some((skill) => skill === undefined)
  ) {
    return undefined;
  }
  return {
    id,
    subjectId,
    roleFactIds,
    action,
    part,
    ...(scale === undefined ? {} : { scale }),
    ...(outcome === undefined ? {} : { outcome }),
    ...(consequence === undefined ? {} : { consequence }),
    skills: skills as LedgerFieldView[],
    strength,
    ...(review === undefined ? {} : { review }),
    ...(raw.repeated === true ? { repeated: true as const } : {}),
  };
}

function normalizePattern(value: unknown): LedgerPatternView | undefined {
  const raw = record(value);
  if (raw === undefined || !onlyKeys(raw, ["id", "kind", "text", "entryIds"])) return undefined;
  const id = identifier(raw.id);
  const kind = oneOf(ledgerPatternKinds, raw.kind);
  const patternText = text(raw.text);
  const entryIds = identifiers(raw.entryIds, 2);
  if (
    id === undefined ||
    kind === undefined ||
    patternText === undefined ||
    entryIds === undefined
  ) {
    return undefined;
  }
  return { id, kind, text: patternText, entryIds };
}

function normalizeBuild(value: unknown): LedgerBuildView | undefined | null {
  if (value === undefined) return undefined;
  const raw = record(value);
  if (raw === undefined) return null;
  if (raw.status === "pending" && onlyKeys(raw, ["status"])) return { status: "pending" };
  if (raw.status === "failed" && onlyKeys(raw, ["status"])) return { status: "failed" };
  if (
    raw.status === "done" &&
    onlyKeys(raw, ["status", "outcome"]) &&
    typeof raw.outcome === "string" &&
    outcomePattern.test(raw.outcome)
  ) {
    return { status: "done", outcome: raw.outcome };
  }
  return null;
}

function normalizeLedger(value: unknown): LedgerScreenView["ledger"] | null {
  if (value === undefined) return undefined;
  const raw = record(value);
  const keys = ["version", "profileVersion", "createdAt", "entries", "patterns"];
  if (raw === undefined || !onlyKeys(raw, keys)) return null;
  const version = positive(raw.version);
  const profileVersion = positive(raw.profileVersion);
  const createdAt =
    typeof raw.createdAt === "string" && timestampPattern.test(raw.createdAt)
      ? raw.createdAt
      : undefined;
  if (
    version === undefined ||
    profileVersion === undefined ||
    createdAt === undefined ||
    !Array.isArray(raw.entries) ||
    raw.entries.length > maximumEntries ||
    !Array.isArray(raw.patterns) ||
    raw.patterns.length > maximumPatterns
  ) {
    return null;
  }
  const entries = raw.entries.map(normalizeEntry);
  const patterns = raw.patterns.map(normalizePattern);
  if (entries.some((entry) => entry === undefined)) return null;
  if (patterns.some((pattern) => pattern === undefined)) return null;
  return {
    version,
    profileVersion,
    createdAt,
    entries: entries as LedgerEntryView[],
    patterns: patterns as LedgerPatternView[],
  };
}

function normalizeView(value: unknown): LedgerScreenView | undefined {
  const raw = record(value);
  if (raw === undefined || !onlyKeys(raw, ["ledger", "stale", "reviewedVersion", "build"])) {
    return undefined;
  }
  const ledger = normalizeLedger(raw.ledger);
  const build = normalizeBuild(raw.build);
  const reviewedVersion =
    raw.reviewedVersion === undefined ? undefined : positive(raw.reviewedVersion);
  if (
    ledger === null ||
    build === null ||
    typeof raw.stale !== "boolean" ||
    (raw.reviewedVersion !== undefined && reviewedVersion === undefined)
  ) {
    return undefined;
  }
  return {
    ...(ledger === undefined ? {} : { ledger }),
    stale: raw.stale,
    ...(reviewedVersion === undefined ? {} : { reviewedVersion }),
    ...(build === undefined ? {} : { build }),
  };
}

export function validateLedgerInput(value: unknown): LedgerInput | undefined {
  const raw = record(value);
  if (raw === undefined || !onlyKeys(raw, ["workspaceId", "profileId", "extend"])) return undefined;
  const workspaceId = identifier(raw.workspaceId);
  const profileId = identifier(raw.profileId);
  if (raw.extend !== undefined && raw.extend !== true) return undefined;
  return workspaceId === undefined || profileId === undefined
    ? undefined
    : { workspaceId, profileId, ...(raw.extend === true ? { extend: true as const } : {}) };
}

export function normalizeLedgerResult(value: unknown): LedgerResult | undefined {
  const raw = record(value);
  if (raw === undefined || !onlyKeys(raw, ["workspaceId", "profileId", "view"])) return undefined;
  const workspaceId = identifier(raw.workspaceId);
  const profileId = identifier(raw.profileId);
  if (workspaceId === undefined || profileId === undefined) return undefined;
  if (raw.view === null) return { workspaceId, profileId, view: null };
  const view = normalizeView(raw.view);
  return view === undefined ? undefined : { workspaceId, profileId, view };
}

function normalizeCorrection(value: unknown): LedgerCorrectionInput | undefined {
  const raw = record(value);
  const entryId = identifier(raw?.entryId);
  if (raw === undefined || entryId === undefined) return undefined;
  switch (raw.kind) {
    case "correct": {
      const field = oneOf(ledgerCorrectableFields, raw.field);
      const fieldValue = text(raw.value);
      return onlyKeys(raw, ["kind", "entryId", "field", "value"]) &&
        field !== undefined &&
        fieldValue !== undefined
        ? { kind: "correct", entryId, field, value: fieldValue }
        : undefined;
    }
    case "part": {
      const part = oneOf(ledgerParts, raw.part);
      return onlyKeys(raw, ["kind", "entryId", "part"]) && part !== undefined
        ? { kind: "part", entryId, part }
        : undefined;
    }
    case "wrong":
      return onlyKeys(raw, ["kind", "entryId", "wrong"]) && typeof raw.wrong === "boolean"
        ? { kind: "wrong", entryId, wrong: raw.wrong }
        : undefined;
    case "usage": {
      if (!onlyKeys(raw, ["kind", "entryId", "usage"])) return undefined;
      if (raw.usage === null) return { kind: "usage", entryId, usage: null };
      const usage = oneOf(ledgerUsageLevels, raw.usage);
      return usage === undefined ? undefined : { kind: "usage", entryId, usage };
    }
    default:
      return undefined;
  }
}

export function validateLedgerCorrectInput(value: unknown): LedgerCorrectInput | undefined {
  const raw = record(value);
  const keys = ["workspaceId", "profileId", "baseVersion", "corrections"];
  if (raw === undefined || !onlyKeys(raw, keys)) return undefined;
  const scope = validateLedgerInput({ workspaceId: raw.workspaceId, profileId: raw.profileId });
  const baseVersion = positive(raw.baseVersion);
  if (
    scope === undefined ||
    baseVersion === undefined ||
    !Array.isArray(raw.corrections) ||
    raw.corrections.length < 1 ||
    raw.corrections.length > maximumCorrections
  ) {
    return undefined;
  }
  const corrections = raw.corrections.map(normalizeCorrection);
  if (corrections.some((correction) => correction === undefined)) return undefined;
  return { ...scope, baseVersion, corrections: corrections as LedgerCorrectionInput[] };
}
