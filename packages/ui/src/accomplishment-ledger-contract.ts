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

/** One field: quoted fields carry the evidence's words; a field without a quote is inferred. */
export interface LedgerFieldView<Value extends string = string> {
  readonly value: Value;
  readonly quote?: string | undefined;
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
const maximumEntries = 200;
const maximumPatterns = 40;
const maximumSkills = 12;
const maximumIds = 20;
const maximumText = 1_000;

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
  if (raw === undefined || !onlyKeys(raw, ["value", "quote"])) return undefined;
  const fieldValue = read(raw.value);
  const quote = raw.quote === undefined ? undefined : text(raw.quote);
  if (fieldValue === undefined || (raw.quote !== undefined && quote === undefined)) {
    return undefined;
  }
  return quote === undefined ? { value: fieldValue } : { value: fieldValue, quote };
}

/** An optional text field: absent stays absent, a malformed one is null. */
function optionalField(value: unknown): LedgerFieldView | undefined | null {
  if (value === undefined) return undefined;
  return field(value, text) ?? null;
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
  if (raw === undefined || !onlyKeys(raw, ["workspaceId", "profileId"])) return undefined;
  const workspaceId = identifier(raw.workspaceId);
  const profileId = identifier(raw.profileId);
  return workspaceId === undefined || profileId === undefined
    ? undefined
    : { workspaceId, profileId };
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
