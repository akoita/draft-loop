/*
 * The run's CV selection as Run details shows it (#3546): which accomplishments the CV must or
 * should include and which it leaves out, each with what it says, its role, the job requirements
 * it answers and the reason. The host resolves ledger entries and requirement ids to their text,
 * so only user-visible text crosses the bridge. Runs without the selection step show nothing.
 * The API imports this module, so it holds no translated text: run-cv-selection-view does.
 */

export type CvSelectionViewTier = "must-include" | "should-include" | "cut";

export type CvSelectionViewAbsence =
  | "no-profile"
  | "no-requirements"
  | "no-ledger"
  | "stale-ledger"
  | "storage-unavailable"
  | "failed";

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

/** What the application layer reads of a run's selection, as the API receives it. */
export type RecordedRunCvSelection =
  | {
      readonly status: "selected";
      readonly items: readonly RunCvSelectionItemView[];
      readonly unansweredRequirementIds: readonly string[];
    }
  | { readonly status: "none"; readonly reason: CvSelectionViewAbsence };

/** The view the API sends: requirement ids resolved to text (the id when unknown). */
export function runCvSelectionView(
  recorded: RecordedRunCvSelection,
  requirementTexts: ReadonlyMap<string, string>,
): RunCvSelectionView {
  if (recorded.status === "none") return { status: "none", reason: recorded.reason };
  const resolve = (ids: readonly string[]) => ids.map((id) => requirementTexts.get(id) ?? id);
  return {
    status: "selected",
    items: recorded.items.map(
      ({ entryId, tier, action, role, supports, partlySupports, reason }) => ({
        entryId,
        tier,
        action,
        role,
        supports: resolve(supports),
        partlySupports: resolve(partlySupports),
        reason,
      }),
    ),
    unanswered: resolve(recorded.unansweredRequirementIds),
  };
}
