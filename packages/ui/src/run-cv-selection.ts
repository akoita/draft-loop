/*
 * The run's CV selection as Run details shows it (#3546): which accomplishments the CV must or
 * should include and which it leaves out, each with what it says, its role, the job requirements
 * it answers and the reason. The host resolves ledger entries and requirement ids to their text,
 * so only user-visible text crosses the bridge. Runs without the selection step show nothing.
 * The API imports this module, so it holds no translated text: run-cv-selection-view does.
 */

export const cvSelectionViewTiers = ["must-include", "should-include", "cut"] as const;
export type CvSelectionViewTier = (typeof cvSelectionViewTiers)[number];

export const cvSelectionViewAbsences = [
  "no-profile",
  "no-requirements",
  "no-ledger",
  "stale-ledger",
  "storage-unavailable",
  "failed",
] as const;
export type CvSelectionViewAbsence = (typeof cvSelectionViewAbsences)[number];

export interface RunCvSelectionItemView {
  /** The ledger entry's id, for list keys only. */
  readonly entryId: string;
  readonly tier: CvSelectionViewTier;
  /** What the accomplishment says was done; empty when its ledger could not be read. */
  readonly action: string;
  /** The role it belongs to; empty when the profile names none. */
  readonly role: string;
  /** The text of the requirements it supports. */
  readonly supports: readonly string[];
  /** The text of the requirements it partly supports. */
  readonly partlySupports: readonly string[];
  readonly reason: string;
}

export type RunCvSelectionView =
  | {
      readonly status: "selected";
      readonly items: readonly RunCvSelectionItemView[];
      /** The text of the requirements no accomplishment answers. */
      readonly unanswered: readonly string[];
    }
  | { readonly status: "none"; readonly reason: CvSelectionViewAbsence };

/** As many as an accomplishment list holds: every listed entry gets a tier (no schemas import here). */
const maximumItems = 500;
const maximumRequirements = 50;
const maximumText = 2_000;

function record(value: unknown, keys: readonly string[]): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  return Object.keys(raw).every((key) => keys.includes(key)) ? raw : undefined;
}

function text(value: unknown, allowEmpty = false): string | undefined {
  return typeof value === "string" &&
    (allowEmpty || value.length > 0) &&
    value.length <= maximumText
    ? value
    : undefined;
}

function texts(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value) || value.length > maximumRequirements) return undefined;
  const items = value.map((item) => text(item));
  return items.every((item): item is string => item !== undefined) ? items : undefined;
}

function itemView(value: unknown): RunCvSelectionItemView | undefined {
  const raw = record(value, [
    "entryId",
    "tier",
    "action",
    "role",
    "supports",
    "partlySupports",
    "reason",
  ]);
  if (raw === undefined) return undefined;
  const entryId = text(raw.entryId);
  const tier = (cvSelectionViewTiers as readonly unknown[]).includes(raw.tier)
    ? (raw.tier as CvSelectionViewTier)
    : undefined;
  const action = text(raw.action, true);
  const role = text(raw.role, true);
  const supports = texts(raw.supports);
  const partlySupports = texts(raw.partlySupports);
  const reason = text(raw.reason);
  if (
    entryId === undefined ||
    tier === undefined ||
    action === undefined ||
    role === undefined ||
    supports === undefined ||
    partlySupports === undefined ||
    reason === undefined
  ) {
    return undefined;
  }
  return { entryId, tier, action, role, supports, partlySupports, reason };
}

/** The view with only its known fields, or `undefined` when the value does not have its shape. */
export function normalizeRunCvSelection(value: unknown): RunCvSelectionView | undefined {
  const none = record(value, ["status", "reason"]);
  if (none?.status === "none") {
    return (cvSelectionViewAbsences as readonly unknown[]).includes(none.reason)
      ? { status: "none", reason: none.reason as CvSelectionViewAbsence }
      : undefined;
  }
  const raw = record(value, ["status", "items", "unanswered"]);
  if (raw?.status !== "selected" || !Array.isArray(raw.items)) return undefined;
  if (raw.items.length > maximumItems) return undefined;
  const items = raw.items.map(itemView);
  const unanswered = texts(raw.unanswered);
  if (
    !items.every((item): item is RunCvSelectionItemView => item !== undefined) ||
    unanswered === undefined
  ) {
    return undefined;
  }
  return { status: "selected", items, unanswered };
}

/** What the application layer reads of a run's selection, as the host receives it. */
export type RecordedRunCvSelection =
  | {
      readonly status: "selected";
      readonly items: readonly {
        readonly entryId: string;
        readonly tier: CvSelectionViewTier;
        readonly action: string;
        readonly role: string;
        readonly supports: readonly string[];
        readonly partlySupports: readonly string[];
        readonly reason: string;
      }[];
      readonly unansweredRequirementIds: readonly string[];
    }
  | { readonly status: "none"; readonly reason: CvSelectionViewAbsence };

/** The view the host sends: requirement ids resolved to text (the id when unknown). */
export function runCvSelectionView(
  recorded: RecordedRunCvSelection,
  requirementTexts: ReadonlyMap<string, string>,
): RunCvSelectionView | undefined {
  if (recorded.status === "none") return normalizeRunCvSelection(recorded);
  const resolve = (ids: readonly string[]) =>
    ids
      .slice(0, maximumRequirements)
      .map((id) => (requirementTexts.get(id) ?? id).slice(0, maximumText));
  return normalizeRunCvSelection({
    status: "selected",
    items: recorded.items.slice(0, maximumItems).map((item) => ({
      entryId: item.entryId.slice(0, maximumText),
      tier: item.tier,
      action: item.action.slice(0, maximumText),
      role: item.role.slice(0, maximumText),
      supports: resolve(item.supports),
      partlySupports: resolve(item.partlySupports),
      reason: item.reason.slice(0, maximumText),
    })),
    unanswered: resolve(recorded.unansweredRequirementIds),
  });
}
