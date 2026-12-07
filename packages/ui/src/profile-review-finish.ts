import { t } from "@lingui/core/macro";
/**
 * The one way to finish a Career profile review (#3593).
 *
 * Finishing used to take two buttons in a fixed order: save the draft, then mark it reviewed. This
 * model turns the loaded draft into one answer: can the person finish now, what finishing does,
 * and why not when they cannot. On the simple displays (Guided and Standard) Redakloop decides for
 * the person: points nobody answered are kept as they are, so finishing is always one click.
 */
import type {
  CanonicalCandidateProfileFactResult,
  CanonicalCandidateProfileIssueResult,
  CanonicalCandidateProfileRecordResult,
} from "./bridge.js";
import { countedNouns } from "./counted-nouns.js";

export type ProfileFinishKind = "ready" | "points-left" | "reviewed" | "unavailable";

export interface ProfileFinish {
  readonly kind: ProfileFinishKind;
  /** Points (issues) in the draft that nobody answered yet. */
  readonly openCount: number;
  /** The draft differs from the saved version, so finishing saves it first. */
  readonly changed: boolean;
  readonly canFinish: boolean;
  /** One sentence: what the person is about to do, or why they cannot yet. */
  readonly detail: string;
  readonly actionLabel: string;
  /** What the action does, shown under it. */
  readonly effect: string;
}

export interface ProfileFinishInput {
  readonly record: CanonicalCandidateProfileRecordResult;
  readonly draftFacts: readonly CanonicalCandidateProfileFactResult[];
  readonly draftIssues: readonly CanonicalCandidateProfileIssueResult[];
  /** Only the latest draft can be finished. */
  readonly editable: boolean;
  /** Simple displays keep unanswered points as they are instead of asking about each one. */
  readonly keepOpenPoints: boolean;
  /** The host lists accomplishments, so finishing starts that list too. */
  readonly listsAccomplishments: boolean;
}

function openCount(issues: readonly CanonicalCandidateProfileIssueResult[]): number {
  return issues.filter((issue) => issue.status === "open").length;
}

/**
 * The issues a finish saves: on simple displays every open point is kept as it is (acknowledged).
 * Returns the same array when nothing changes, so callers can compare by reference.
 */
export function profileIssuesForFinish(
  issues: readonly CanonicalCandidateProfileIssueResult[],
  keepOpenPoints: boolean,
): readonly CanonicalCandidateProfileIssueResult[] {
  if (!keepOpenPoints || openCount(issues) === 0) return issues;
  return issues.map((issue) =>
    issue.status === "open" ? { ...issue, status: "acknowledged" as const } : issue,
  );
}

/** Projects the finish action from the loaded draft. */
export function projectProfileFinish({
  record,
  draftFacts,
  draftIssues,
  editable,
  keepOpenPoints,
  listsAccomplishments,
}: ProfileFinishInput): ProfileFinish {
  const open = openCount(draftIssues);
  const changed = draftFacts !== record.facts || draftIssues !== record.issues;
  const actionLabel = listsAccomplishments
    ? t`Finish and list my accomplishments`
    : t`Finish review`;
  const effect = listsAccomplishments
    ? t`Saves your choices, marks the profile reviewed and lists your accomplishments (one model call).`
    : t`Saves your choices and marks the profile reviewed.`;
  const base = { openCount: open, changed, actionLabel, effect };
  if (record.status === "reviewed") {
    return {
      ...base,
      kind: "reviewed",
      canFinish: false,
      detail: t`This profile is reviewed. New applications use it.`,
    };
  }
  if (!editable) {
    return {
      ...base,
      kind: "unavailable",
      canFinish: false,
      detail: t`This is an older version. Open the latest one to finish the review.`,
    };
  }
  if (record.facts.length === 0 || draftFacts.length === 0) {
    return {
      ...base,
      kind: "unavailable",
      canFinish: false,
      detail: t`This draft has no facts. Restore at least one, or build the profile again.`,
    };
  }
  if (open > 0 && !keepOpenPoints) {
    return {
      ...base,
      kind: "points-left",
      canFinish: false,
      detail: t`${countedNouns.issue(open)} left to acknowledge or resolve.`,
    };
  }
  return {
    ...base,
    kind: "ready",
    canFinish: true,
    detail:
      open > 0
        ? t`${countedNouns.issue(open)} found in your files will be kept as they are. You can look at them first, or finish now.`
        : t`Everything is checked. Finish so new applications use this profile.`,
  };
}

export interface ProfileFinishSteps {
  readonly edit: (input: {
    readonly profileId: string;
    readonly expectedVersion: number;
    readonly patch: {
      readonly facts: readonly CanonicalCandidateProfileFactResult[];
      readonly issues: readonly CanonicalCandidateProfileIssueResult[];
    };
  }) => Promise<CanonicalCandidateProfileRecordResult>;
  readonly review: (
    profileId: string,
    version: number,
  ) => Promise<CanonicalCandidateProfileRecordResult>;
  /** Starts the accomplishment list; absent on a host without one. */
  readonly listAccomplishments?: ((profileId: string) => Promise<unknown>) | undefined;
}

/**
 * Runs the one-click finish: save the draft when it changed, mark the saved version reviewed,
 * then start the accomplishment list. A list that does not start leaves the review done; the
 * list section offers the build again. Resolves to the reviewed version.
 */
export async function finishProfileReview(
  {
    record,
    draftFacts,
    draftIssues,
    keepOpenPoints,
  }: {
    readonly record: CanonicalCandidateProfileRecordResult;
    readonly draftFacts: readonly CanonicalCandidateProfileFactResult[];
    readonly draftIssues: readonly CanonicalCandidateProfileIssueResult[];
    readonly keepOpenPoints: boolean;
  },
  steps: ProfileFinishSteps,
): Promise<CanonicalCandidateProfileRecordResult> {
  const issues = profileIssuesForFinish(draftIssues, keepOpenPoints);
  let version = record.version;
  if (draftFacts !== record.facts || issues !== record.issues) {
    const saved = await steps.edit({
      profileId: record.profileId,
      expectedVersion: record.version,
      patch: { facts: draftFacts, issues },
    });
    version = saved.version;
  }
  const reviewed = await steps.review(record.profileId, version);
  if (steps.listAccomplishments !== undefined) {
    await steps.listAccomplishments(record.profileId).catch(() => undefined);
  }
  return reviewed;
}
