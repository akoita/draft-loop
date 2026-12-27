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

export interface LedgerResult {
  readonly workspaceId: string;
  readonly profileId: string;
  /** Null when the profile has neither a ledger nor a build. */
  readonly view: LedgerScreenView | null;
}
