import type {
  CanonicalCandidateProfileFactCategory,
  CanonicalCandidateProfileIssueSeverity,
  CanonicalCandidateProfileIssueStatus,
} from "@draft-loop/domain";
import { maximumCanonicalCandidateProfileIdLength } from "@draft-loop/domain";
import { plural, t } from "@lingui/core/macro";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CanonicalCandidateProfileFactResult,
  CanonicalCandidateProfileIssueResult,
  CanonicalCandidateProfileListResult,
  CanonicalCandidateProfileRecordResult,
} from "./bridge.js";
import type { CareerEvidenceCapabilities } from "./career-evidence.js";
import { DisplayFold } from "./display-fold.js";
import { useDisplayPreference, useShowEverything } from "./display-preference.js";
import type { CandidateProfileSelection } from "./model.js";
import { providerDisplayName } from "./model-profile-presentation.js";
import type { HostProfileCapabilities } from "./native.js";
import {
  defaultProfileToAutoload,
  findReviewedCanonicalCandidateProfileChoice,
  parseReviewedCanonicalCandidateProfileCatalogResult,
  type ReviewedCanonicalCandidateProfileSummary,
  reviewedCanonicalCandidateProfileChoice,
  type SavedCanonicalCandidateProfileSummary,
  savedCanonicalCandidateProfileLabel,
} from "./profile-catalog.js";
import {
  ProfileDerivationEstimateNote,
  useProfileDerivationEstimate,
} from "./profile-derivation-estimate.js";
import {
  type ProfileDerivationUsage,
  profileDerivationUsageSummary,
} from "./profile-derivation-usage.js";
import { ProfileFactSuggestions, useProfileFactSuggestions } from "./profile-fact-suggestions.js";
import {
  FactUsageSelect,
  factUsageExplanation,
  type ProfileFactUsageControls,
  SectionUsageSelect,
  useProfileFactUsage,
} from "./profile-fact-usage.js";
import { ProfileFinishBox } from "./profile-finish-box.js";
import {
  nextProfileGenerationProgress,
  type ProfileGenerationActivity,
  ProfileGenerationCancel,
  ProfileGenerationProgress,
  type ProfileGenerationProgressState,
} from "./profile-generation-progress.js";
import { ProfileIssueBulkStatus } from "./profile-issue-bulk-status.js";
import { ProfileLedger } from "./profile-ledger.js";
import {
  type CanonicalCandidateProfileOutcome,
  canSelectReviewedCanonicalCandidateProfile,
  isCanonicalCandidateProfileGenerationCancelled,
  projectCanonicalCandidateProfileOperationResult,
  projectCanonicalCandidateProfileOutcome,
  safeCanonicalCandidateProfileFeedback,
} from "./profile-outcome.js";
import { ProfilePointList } from "./profile-points.js";
import {
  humanizeProfileCategory,
  humanizeProfileFieldLabel,
  profileIssueCodeLabel,
  sourceCountLabel,
  truncateProfileText,
} from "./profile-presentation.js";
import { ProfileRebuildCard } from "./profile-rebuild-card.js";
import { finishProfileReview, projectProfileFinish } from "./profile-review-finish.js";
import {
  factCountLabel,
  issueCountLabel,
  profileFactCategoriesStartOpen,
  profileIssueGroupStartsOpen,
  projectProfileFactCategories,
} from "./profile-review-navigation.js";
import { defaultCareerProfileName, projectProfileStatus } from "./profile-status.js";
import {
  ProfileGenerationAction,
  ProfileStatusSummary,
  ProfileVersionDetails,
  ProfileVersionHistory,
  useEvidenceSourceCount,
  useProfileFreshness,
} from "./profile-status-view.js";
import { unnamedProjectCount } from "./project-names-contract.js";
import { redakloopDecides } from "./simple-path.js";
import { useAutoRebuild } from "./simple-path-profile.js";

export { ProfileGenerationAction } from "./profile-status-view.js";

const profileIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
const absoluteUrlPattern = /\b(?:https?|ftp):\/\/[^\s<>"']+/giu;
const generationProgressPollMs = 1000;
const maximumProfileIdLength = maximumCanonicalCandidateProfileIdLength;

export type CanonicalCandidateProfileCapabilities = Required<
  Omit<
    HostProfileCapabilities,
    | "listReviewedCanonicalCandidateProfiles"
    | "listCanonicalCandidateProfileSummaries"
    | "getCanonicalCandidateProfileProgress"
    | "cancelCanonicalCandidateProfileGeneration"
    | "getTransmissionGrant"
  >
> &
  Pick<
    HostProfileCapabilities,
    | "listReviewedCanonicalCandidateProfiles"
    | "listCanonicalCandidateProfileSummaries"
    | "getCanonicalCandidateProfileProgress"
    | "cancelCanonicalCandidateProfileGeneration"
    | "getTransmissionGrant"
  >;

export interface ProfileWorkspaceProps {
  readonly workspaceId: string;
  readonly capabilities: HostProfileCapabilities;
  readonly selectedProfile: CandidateProfileSelection | null;
  readonly onSelectionChange: (selection: CandidateProfileSelection | null) => void;
  readonly onPendingChange?: (workspaceId: string, pending: boolean) => void;
  /** Reports a generation as it starts, progresses and ends, so Home can show it in progress. */
  readonly onGenerationChange?: (
    workspaceId: string,
    generation: ProfileGenerationActivity | null,
  ) => void;
  /** Reads the selected career evidence, so the approval can say how many sources it sends. */
  readonly evidence?: CareerEvidenceCapabilities;
  /** The company whose model builds the profile (the author), as the approval names it. */
  readonly providerCompany?: string;
  /** A demo workspace builds the profile from local fixtures; the approval says nothing is sent. */
  readonly fixtureMode?: boolean;
}

/** The packaged host exposes the profile panel only when the whole API is present. */
export function hasCanonicalCandidateProfileCapabilities(
  capabilities: HostProfileCapabilities,
): capabilities is CanonicalCandidateProfileCapabilities {
  return (
    capabilities.deriveCanonicalCandidateProfile !== undefined &&
    capabilities.getCanonicalCandidateProfile !== undefined &&
    capabilities.listCanonicalCandidateProfileVersions !== undefined &&
    capabilities.editCanonicalCandidateProfile !== undefined &&
    capabilities.reviewCanonicalCandidateProfile !== undefined
  );
}

/** Profile identifiers are opaque, bounded tokens, never local paths or URLs. */
export function isCanonicalCandidateProfileId(value: string): boolean {
  return value.length > 0 && value.length <= maximumProfileIdLength && profileIdPattern.test(value);
}

/** Provider consent is scoped to the exact profile ID visible when it was granted. */
export function candidateProfileApprovalAfterIdChange(
  approved: boolean,
  previousProfileId: string,
  nextProfileId: string,
): boolean {
  return previousProfileId === nextProfileId && approved;
}

/** Keep URL-looking content out of renderer text except approved-link fact values. */
export function safeCanonicalCandidateProfileText(value: string, allowUrl = false): string {
  return allowUrl ? value : value.replace(absoluteUrlPattern, "[link omitted]");
}

export function groupCanonicalCandidateProfileFacts(
  facts: readonly CanonicalCandidateProfileFactResult[],
): readonly (readonly [
  CanonicalCandidateProfileFactCategory,
  readonly CanonicalCandidateProfileFactResult[],
])[] {
  const grouped = new Map<
    CanonicalCandidateProfileFactCategory,
    CanonicalCandidateProfileFactResult[]
  >();
  for (const fact of facts) {
    const current = grouped.get(fact.category);
    if (current === undefined) grouped.set(fact.category, [fact]);
    else current.push(fact);
  }
  return [...grouped.entries()];
}

export type CanonicalCandidateProfileIssueGroups = ReadonlyMap<
  CanonicalCandidateProfileIssueSeverity,
  ReadonlyMap<CanonicalCandidateProfileIssueStatus, readonly CanonicalCandidateProfileIssueResult[]>
>;

export function groupCanonicalCandidateProfileIssues(
  issues: readonly CanonicalCandidateProfileIssueResult[],
): CanonicalCandidateProfileIssueGroups {
  const grouped = new Map<
    CanonicalCandidateProfileIssueSeverity,
    Map<CanonicalCandidateProfileIssueStatus, CanonicalCandidateProfileIssueResult[]>
  >();
  for (const issue of issues) {
    let byStatus = grouped.get(issue.severity);
    if (byStatus === undefined) {
      byStatus = new Map();
      grouped.set(issue.severity, byStatus);
    }
    const current = byStatus.get(issue.status);
    if (current === undefined) byStatus.set(issue.status, [issue]);
    else current.push(issue);
  }
  return grouped;
}

export function canEditCanonicalCandidateProfile(
  record: CanonicalCandidateProfileRecordResult | null,
  latestVersion: number | null,
): boolean {
  return record !== null && record.status === "draft" && record.version === latestVersion;
}

export function candidateProfileSelectionForRecord(
  record: CanonicalCandidateProfileRecordResult | null,
): CandidateProfileSelection | null {
  return record !== null && canSelectReviewedCanonicalCandidateProfile(record)
    ? { profileId: record.profileId, version: record.version }
    : null;
}

/** True when the outcome is shown as a single failure or empty callout instead of status text. */
export function isProfileOutcomeCallout(outcome: CanonicalCandidateProfileOutcome): boolean {
  return outcome.kind === "extraction-failure" || (outcome.kind === "empty" && outcome.retry);
}

function ProfileOutcomeCallout({
  outcome,
}: {
  readonly outcome: CanonicalCandidateProfileOutcome;
}) {
  const failed = outcome.kind === "extraction-failure";
  return (
    <section
      className={`profile-outcome ${failed ? "profile-outcome-failure" : "profile-outcome-empty"}`}
      aria-label={t`Profile generation result`}
    >
      <strong className="profile-outcome-title">
        {failed
          ? t`Profile generation failed. No facts were saved.`
          : t`This profile version has no facts.`}
      </strong>
      {outcome.failureReasons.length === 0 ? null : (
        <ul aria-label={t`Recorded cause`}>
          {outcome.failureReasons.map((reason) => (
            <li key={reason}>{safeCanonicalCandidateProfileFeedback(reason)}</li>
          ))}
        </ul>
      )}
      <p>
        {failed
          ? t`Fix the cause above, then retry. Retrying sends your selected career evidence again and may use provider credits. Renaming the profile does not help.`
          : t`Check that the selected career evidence includes the facts you need, then retry. Retrying sends your selected career evidence again and may use provider credits.`}
      </p>
    </section>
  );
}

export function ProfileOutcomeFeedback({
  outcome,
  showMessage = true,
}: {
  readonly outcome: CanonicalCandidateProfileOutcome;
  readonly showMessage?: boolean;
}) {
  if (isProfileOutcomeCallout(outcome)) return <ProfileOutcomeCallout outcome={outcome} />;
  return (
    <section className="profile-outcome" aria-label={t`Profile generation result`}>
      {showMessage ? <p>{outcome.message}</p> : null}
      {outcome.failureReasons.length === 0 ? null : (
        <ul aria-label={t`Saved profile issue guidance`}>
          {outcome.failureReasons.map((reason) => (
            <li key={reason}>{safeCanonicalCandidateProfileFeedback(reason)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** One content-free line telling how a generation split unchanged and re-extracted sources. */
export function profileSourceReuseSummary(reused: number, extracted: number): string {
  return plural(reused, {
    one: `Reused # unchanged source; extracted ${extracted}.`,
    other: `Reused # unchanged sources; extracted ${extracted}.`,
  });
}

function latestVersionOf(
  history: readonly CanonicalCandidateProfileRecordResult[],
  record: CanonicalCandidateProfileRecordResult | null,
): number | null {
  return history.at(-1)?.version ?? record?.version ?? null;
}

function ProvenanceList({
  label,
  references,
}: {
  readonly label: string;
  readonly references: CanonicalCandidateProfileFactResult["provenance"];
}) {
  return (
    <fieldset className="profile-provenance" aria-label={label}>
      {references.map((reference) => (
        <dl className="profile-provenance-entry" key={JSON.stringify(reference)}>
          <div>
            <dt>{t`Store`}</dt>
            <dd>{safeCanonicalCandidateProfileText(reference.storeId)}</dd>
          </div>
          <div>
            <dt>{t`CKB`}</dt>
            <dd>{safeCanonicalCandidateProfileText(reference.knowledgeBaseId)}</dd>
          </div>
          <div>
            <dt>{t`Source`}</dt>
            <dd>{safeCanonicalCandidateProfileText(reference.sourceId)}</dd>
          </div>
          <div>
            <dt>{t`Version`}</dt>
            <dd>{safeCanonicalCandidateProfileText(reference.versionId)}</dd>
          </div>
          <div>
            <dt>{t`Kind`}</dt>
            <dd>{reference.kind}</dd>
          </div>
        </dl>
      ))}
    </fieldset>
  );
}

function ProfileFact({
  fact,
  editable,
  usage,
  onValueChange,
  onRemove,
}: {
  readonly fact: CanonicalCandidateProfileFactResult;
  readonly editable: boolean;
  readonly usage?: ProfileFactUsageControls | undefined;
  readonly onValueChange: (value: string) => void;
  readonly onRemove: () => void;
}) {
  const allowUrl = fact.category === "approved-link";
  const inputId = `profile-fact-value-${fact.id.replace(/[^A-Za-z0-9_-]/gu, "-")}`;
  return (
    <li className="profile-fact">
      <div className="profile-fact-row">
        <label className="profile-fact-label" htmlFor={inputId}>
          {safeCanonicalCandidateProfileText(humanizeProfileFieldLabel(fact.field))}
        </label>
        <input
          id={inputId}
          className="profile-fact-value"
          type="text"
          aria-label={t`Value for fact ${fact.id}`}
          value={safeCanonicalCandidateProfileText(fact.value, allowUrl)}
          disabled={!editable}
          onChange={(event) =>
            onValueChange(
              allowUrl ? event.target.value : safeCanonicalCandidateProfileText(event.target.value),
            )
          }
        />
        <span className="profile-fact-sources meta-chip">
          {sourceCountLabel(fact.provenance.length)}
        </span>
        {usage === undefined ? null : (
          <FactUsageSelect
            fact={fact}
            label={safeCanonicalCandidateProfileText(humanizeProfileFieldLabel(fact.field))}
            controls={usage}
          />
        )}
        {editable ? (
          <button
            className="button button-quiet profile-remove"
            type="button"
            aria-label={t`Remove fact`}
            onClick={onRemove}
          >{t`Remove`}</button>
        ) : null}
      </div>
      <details className="profile-fact-details">
        <summary>{t`Details`}</summary>
        <div className="profile-fact-details-body">
          <span className="profile-opaque-id">
            {t`Field`} {safeCanonicalCandidateProfileText(fact.field)}
          </span>
          {fact.subjectId === undefined ? null : (
            <span className="profile-opaque-id">
              {t`subject`} {safeCanonicalCandidateProfileText(fact.subjectId)}
            </span>
          )}
          <ProvenanceList label={t`Provenance for fact ${fact.id}`} references={fact.provenance} />
        </div>
      </details>
    </li>
  );
}

function describeReferencedFact(fact: CanonicalCandidateProfileFactResult | undefined): string {
  if (fact === undefined) return "unavailable fact";
  const label = safeCanonicalCandidateProfileText(humanizeProfileFieldLabel(fact.field));
  const value = safeCanonicalCandidateProfileText(fact.value);
  return `${truncateProfileText(label)}: ${truncateProfileText(value)}`;
}

function ProfileIssue({
  issue,
  factsById,
  editable,
  onStatusChange,
}: {
  readonly issue: CanonicalCandidateProfileIssueResult;
  readonly factsById: ReadonlyMap<string, CanonicalCandidateProfileFactResult>;
  readonly editable: boolean;
  readonly onStatusChange: (status: CanonicalCandidateProfileIssueStatus) => void;
}) {
  return (
    <li className="profile-issue">
      <div className="profile-issue-heading">
        <strong>{profileIssueCodeLabel(issue.code)}</strong>
        <span className={`profile-issue-severity profile-issue-${issue.severity}`}>
          {issue.severity}
        </span>
      </div>
      <p>{safeCanonicalCandidateProfileText(issue.message)}</p>
      <label className="profile-issue-status">
        <span>{t`Status`}</span>
        <select
          aria-label={t`Status for issue ${issue.id}`}
          value={issue.status}
          disabled={!editable}
          onChange={(event) =>
            onStatusChange(event.target.value as CanonicalCandidateProfileIssueStatus)
          }
        >
          <option value="open">{t`Open`}</option>
          <option value="acknowledged">{t`Acknowledged`}</option>
          <option value="resolved">{t`Resolved`}</option>
        </select>
      </label>
      {issue.factIds.length === 0 ? null : (
        <span className="profile-issue-facts">
          {t`Facts:`}{" "}
          {issue.factIds.map((factId) => describeReferencedFact(factsById.get(factId))).join("; ")}
        </span>
      )}
      {issue.sourceRefs.length === 0 ? null : (
        <details className="profile-fact-details">
          <summary>{t`Details`}</summary>
          <div className="profile-fact-details-body">
            <ProvenanceList
              label={t`Provenance for issue ${issue.id}`}
              references={issue.sourceRefs}
            />
          </div>
        </details>
      )}
    </li>
  );
}

/** Scrolls to a section heading of the review and moves focus there. */
function focusProfileSection(id: string): void {
  const target = document.getElementById(id);
  target?.scrollIntoView({ block: "start" });
  target?.focus();
}

export function ProfileDetails({
  record,
  draftFacts,
  draftIssues,
  editable,
  busy,
  failureRecorded = false,
  usage,
  onFactValueChange,
  onRemoveFact,
  onIssueStatusChange,
  onSave,
  onFinish,
  listsAccomplishments = false,
}: {
  readonly record: CanonicalCandidateProfileRecordResult;
  readonly draftFacts: readonly CanonicalCandidateProfileFactResult[];
  readonly draftIssues: readonly CanonicalCandidateProfileIssueResult[];
  readonly editable: boolean;
  readonly busy: boolean;
  /** The version records a failed generation whose cause is shown in the outcome callout. */
  readonly failureRecorded?: boolean;
  /** Usage level controls (#2259); absent on a host without them. */
  readonly usage?: ProfileFactUsageControls | undefined;
  readonly onFactValueChange: (factId: string, value: string) => void;
  readonly onRemoveFact: (factId: string) => void;
  readonly onIssueStatusChange: (
    issueId: string,
    status: CanonicalCandidateProfileIssueStatus,
  ) => void;
  readonly onSave: () => void;
  readonly onFinish: () => void;
  /** The host lists accomplishments, so finishing starts that list too. */
  readonly listsAccomplishments?: boolean;
}) {
  const factGroups = useMemo(() => groupCanonicalCandidateProfileFacts(draftFacts), [draftFacts]);
  const issueGroups = useMemo(
    () => groupCanonicalCandidateProfileIssues(draftIssues),
    [draftIssues],
  );
  const factsById = useMemo(() => new Map(draftFacts.map((fact) => [fact.id, fact])), [draftFacts]);
  const keepOpenPoints = !useShowEverything();
  const finish = projectProfileFinish({
    record,
    draftFacts,
    draftIssues,
    editable,
    keepOpenPoints,
    listsAccomplishments,
  });
  const [filter, setFilter] = useState("");
  const [factsBaseOpen] = useState(() => profileFactCategoriesStartOpen(draftFacts.length));
  const [factOverrides, setFactOverrides] = useState<
    ReadonlyMap<CanonicalCandidateProfileFactCategory, boolean>
  >(() => new Map());
  const [issueOverrides, setIssueOverrides] = useState<ReadonlyMap<string, boolean>>(
    () => new Map(),
  );
  const factProjection = useMemo(
    () => projectProfileFactCategories(factGroups, filter, factsBaseOpen, factOverrides),
    [factGroups, filter, factsBaseOpen, factOverrides],
  );
  const setAllCategories = (open: boolean) =>
    setFactOverrides(new Map(factGroups.map(([category]) => [category, open])));

  return (
    <>
      {failureRecorded ? (
        <p className="profile-failure-note">{t`This version records a failed generation; its cause is shown above.`}</p>
      ) : (
        <>
          <section className="profile-subsection" aria-labelledby="profile-facts-title">
            <div className="section-heading compact">
              <div>
                <p className="eyebrow">{t`Your facts`}</p>
                <h3 id="profile-facts-title" tabIndex={-1}>{t`Facts by category`}</h3>
              </div>
              <span className="meta-chip">{draftFacts.length}</span>
            </div>
            {factGroups.length === 0 ? (
              <p className="profile-empty">{t`No facts are recorded in this version.`}</p>
            ) : (
              <>
                <div className="profile-facts-toolbar">
                  <input
                    className="profile-facts-filter"
                    type="search"
                    aria-label={t`Filter facts`}
                    placeholder={t`Filter by label or value`}
                    value={filter}
                    onChange={(event) => {
                      setFilter(event.target.value);
                      setFactOverrides(new Map());
                    }}
                  />
                  <button
                    className="button button-quiet"
                    type="button"
                    onClick={() => setAllCategories(true)}
                  >{t`Expand all`}</button>
                  <button
                    className="button button-quiet"
                    type="button"
                    onClick={() => setAllCategories(false)}
                  >{t`Collapse all`}</button>
                  {factProjection.filtering ? (
                    <span className="profile-filter-count" role="status" aria-live="polite">
                      {factProjection.matchCount} {t`of`} {factProjection.totalCount} {t`facts`}
                    </span>
                  ) : null}
                </div>
                {usage === undefined ? null : (
                  <p className="profile-usage-note">{factUsageExplanation()}</p>
                )}
                {factProjection.filtering && factProjection.matchCount === 0 ? (
                  <p className="profile-empty">{t`No facts match this filter.`}</p>
                ) : null}
                <div className="profile-groups">
                  {factProjection.categories.map((view) => (
                    <details
                      className="profile-group profile-category"
                      key={view.category}
                      open={view.open}
                      onToggle={(event) => {
                        const open = event.currentTarget.open;
                        setFactOverrides((current) =>
                          current.get(view.category) === open
                            ? current
                            : new Map(current).set(view.category, open),
                        );
                      }}
                    >
                      <summary className="profile-group-summary">
                        <span id={`profile-facts-${view.category}`}>
                          {humanizeProfileCategory(view.category)}
                        </span>
                        <span className="profile-group-count">
                          {" · "}
                          {factProjection.filtering
                            ? t`${view.facts.length} of ${factCountLabel(view.totalCount)}`
                            : factCountLabel(view.totalCount)}
                        </span>
                      </summary>
                      {usage === undefined ? null : (
                        <SectionUsageSelect
                          category={view.category}
                          label={humanizeProfileCategory(view.category)}
                          controls={usage}
                        />
                      )}
                      <ul className="profile-fact-list">
                        {view.facts.map((fact) => (
                          <ProfileFact
                            key={fact.id}
                            fact={fact}
                            editable={editable}
                            usage={usage}
                            onValueChange={(value) => onFactValueChange(fact.id, value)}
                            onRemove={() => onRemoveFact(fact.id)}
                          />
                        ))}
                      </ul>
                    </details>
                  ))}
                </div>
              </>
            )}
          </section>

          <section className="profile-subsection" aria-labelledby="profile-issues-title">
            <div className="section-heading compact">
              <div>
                <p className="eyebrow">
                  {keepOpenPoints ? t`Issues to check` : t`Review blockers`}
                </p>
                <h3 id="profile-issues-title" tabIndex={-1}>
                  {keepOpenPoints
                    ? t`Where your files may disagree`
                    : t`Issues by severity and status`}
                </h3>
              </div>
              <span className="meta-chip">{draftIssues.length}</span>
            </div>
            {draftIssues.length === 0 ? (
              <p className="profile-empty">{t`No issues are recorded in this version.`}</p>
            ) : keepOpenPoints ? (
              <ProfilePointList
                issues={draftIssues}
                describeMessage={(issue) => safeCanonicalCandidateProfileText(issue.message)}
                describeFacts={(issue) =>
                  issue.factIds
                    .map((factId) => describeReferencedFact(factsById.get(factId)))
                    .join("; ")
                }
                editable={editable}
                onIssueStatusChange={onIssueStatusChange}
              />
            ) : (
              <div className="profile-groups">
                {[...issueGroups.entries()].map(([severity, byStatus]) => (
                  <section
                    className="profile-group"
                    key={severity}
                    aria-labelledby={`profile-issues-${severity}`}
                  >
                    <h4 id={`profile-issues-${severity}`}>{severity}</h4>
                    <ProfileIssueBulkStatus
                      severity={severity}
                      issues={[...byStatus.values()].flat()}
                      editable={editable}
                      onIssueStatusChange={onIssueStatusChange}
                    />
                    {[...byStatus.entries()].map(([status, issues]) => {
                      const groupKey = `${severity}:${status}`;
                      return (
                        <details
                          className="profile-issue-group"
                          key={status}
                          open={issueOverrides.get(groupKey) ?? profileIssueGroupStartsOpen(status)}
                          onToggle={(event) => {
                            const open = event.currentTarget.open;
                            setIssueOverrides((current) =>
                              current.get(groupKey) === open
                                ? current
                                : new Map(current).set(groupKey, open),
                            );
                          }}
                        >
                          <summary className="profile-group-summary">
                            <span>
                              {status.charAt(0).toUpperCase()}
                              {status.slice(1)}
                            </span>
                            <span className="profile-group-count">
                              {" · "}
                              {issueCountLabel(issues.length)}
                            </span>
                          </summary>
                          <ul className="profile-issue-list">
                            {issues.map((issue) => (
                              <ProfileIssue
                                key={issue.id}
                                issue={issue}
                                factsById={factsById}
                                editable={editable}
                                onStatusChange={(nextStatus) =>
                                  onIssueStatusChange(issue.id, nextStatus)
                                }
                              />
                            ))}
                          </ul>
                        </details>
                      );
                    })}
                  </section>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* A failed generation has nothing to save or review. */}
      {failureRecorded ? null : (
        <ProfileFinishBox
          finish={finish}
          busy={busy}
          onFinish={onFinish}
          onSaveForLater={onSave}
          onShowPoints={() => focusProfileSection("profile-issues-title")}
        />
      )}
    </>
  );
}

/** Lists every saved profile (draft or reviewed), newest first; renders nothing when empty. */
export function SavedProfilePicker({
  summaries,
  currentName,
  disabled,
  onChoose,
}: {
  readonly summaries: readonly SavedCanonicalCandidateProfileSummary[];
  readonly currentName: string;
  readonly disabled: boolean;
  readonly onChoose: (summary: SavedCanonicalCandidateProfileSummary) => void;
}) {
  if (summaries.length === 0) return null;
  return (
    <div className="profile-catalog-picker">
      <label htmlFor="saved-profiles">{t`Saved profiles`}</label>
      <select
        id="saved-profiles"
        aria-label={t`Saved profiles`}
        value={summaries.some((summary) => summary.profileId === currentName) ? currentName : ""}
        disabled={disabled}
        onChange={(event) => {
          const chosen = summaries.find((summary) => summary.profileId === event.target.value);
          if (chosen !== undefined) onChoose(chosen);
        }}
      >
        <option value="">{t`Choose a saved profile…`}</option>
        {summaries.map((summary) => (
          <option key={summary.profileId} value={summary.profileId}>
            {savedCanonicalCandidateProfileLabel(summary)}
          </option>
        ))}
      </select>
    </div>
  );
}

export function ProfileWorkspace({
  workspaceId,
  capabilities,
  selectedProfile,
  onSelectionChange,
  onPendingChange,
  onGenerationChange,
  evidence,
  providerCompany,
  fixtureMode = false,
}: ProfileWorkspaceProps) {
  const [profileId, setProfileId] = useState("");
  const [loadedProfileId, setLoadedProfileId] = useState<string | null>(null);
  const [history, setHistory] = useState<readonly CanonicalCandidateProfileRecordResult[]>([]);
  const [record, setRecord] = useState<CanonicalCandidateProfileRecordResult | null>(null);
  const [draftFacts, setDraftFacts] = useState<readonly CanonicalCandidateProfileFactResult[]>([]);
  const [draftIssues, setDraftIssues] = useState<readonly CanonicalCandidateProfileIssueResult[]>(
    [],
  );
  const [providerTransmissionApproved, setProviderTransmissionApproved] = useState(false);
  const factUsage = useProfileFactUsage(workspaceId, capabilities.factUsage);
  const suggestionSavedRef = useRef<() => void>(() => undefined);
  const onSuggestionSaved = useCallback(() => suggestionSavedRef.current(), []);
  const factSuggestions = useProfileFactSuggestions(
    workspaceId,
    loadedProfileId,
    capabilities.factSuggestions,
    onSuggestionSaved,
  );
  const [fullExtraction, setFullExtraction] = useState(false);
  const [sourceReuse, setSourceReuse] = useState<{
    readonly profileId: string;
    readonly version: number;
    readonly reused: number;
    readonly extracted: number;
    readonly usage?: ProfileDerivationUsage;
  } | null>(null);
  const [busy, setBusyState] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [generationStartedAt, setGenerationStartedAt] = useState<number | null>(null);
  const [generationProgress, setGenerationProgress] = useState<
    ProfileGenerationProgressState | undefined
  >(undefined);
  const [cancelRequested, setCancelRequested] = useState(false);
  const generatingProfileIdRef = useRef("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [catalogProfiles, setCatalogProfiles] = useState<
    readonly ReviewedCanonicalCandidateProfileSummary[]
  >([]);
  const [catalogWorkspaceId, setCatalogWorkspaceId] = useState<string | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(
    capabilities.listReviewedCanonicalCandidateProfiles !== undefined,
  );
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogChoice, setCatalogChoice] = useState("");
  const [catalogEpoch, setCatalogEpoch] = useState(0);
  const [savedSummaries, setSavedSummaries] = useState<
    readonly SavedCanonicalCandidateProfileSummary[]
  >([]);
  const [savedSummariesWorkspaceId, setSavedSummariesWorkspaceId] = useState<string | null>(null);
  const autoloadedWorkspaceRef = useRef<string | null>(null);
  const summariesRequestRef = useRef(0);
  const loadSavedProfileRef = useRef<
    ((summary: SavedCanonicalCandidateProfileSummary) => void) | null
  >(null);
  const workspaceIdRef = useRef(workspaceId);
  const catalogRequestRef = useRef(0);
  const selectionRequestRef = useRef(0);
  const catalogChoiceRef = useRef<string | null>(null);
  const selectedProfileRef = useRef(selectedProfile);
  const onSelectionChangeRef = useRef(onSelectionChange);
  const catalogEpochRef = useRef(catalogEpoch);
  const onPendingChangeRef = useRef(onPendingChange);
  const onGenerationChangeRef = useRef(onGenerationChange);
  workspaceIdRef.current = workspaceId;
  onPendingChangeRef.current = onPendingChange;
  onGenerationChangeRef.current = onGenerationChange;
  selectedProfileRef.current = selectedProfile;
  onSelectionChangeRef.current = onSelectionChange;
  catalogEpochRef.current = catalogEpoch;

  const available = hasCanonicalCandidateProfileCapabilities(capabilities);
  const normalizedProfileId = profileId.trim();
  const latestVersion = latestVersionOf(history, record);
  const editable = canEditCanonicalCandidateProfile(record, latestVersion);
  const showEverything = useShowEverything();
  const currentOutcome = projectCanonicalCandidateProfileOutcome(
    record,
    normalizedProfileId,
    loadedProfileId,
    draftFacts,
    draftIssues,
  );
  const outcomeFeedbackShown =
    record !== null &&
    !busy &&
    errorMessage === null &&
    (currentOutcome.retry ||
      currentOutcome.failureReasons.length > 0 ||
      statusMessage !== currentOutcome.message);
  // The failure or empty callout already says this; do not repeat it in the status region.
  const statusText =
    outcomeFeedbackShown &&
    isProfileOutcomeCallout(currentOutcome) &&
    statusMessage === currentOutcome.message
      ? ""
      : statusMessage;
  const selectedThisRecord =
    selectedProfile !== null &&
    record !== null &&
    currentOutcome.kind === "reviewed" &&
    selectedProfile.profileId === record.profileId &&
    selectedProfile.version === record.version;
  // A first profile needs no name: it gets the default once no saved profile can be loaded.
  const defaultNameAllowed =
    capabilities.listCanonicalCandidateProfileSummaries === undefined ||
    (savedSummariesWorkspaceId === workspaceId && savedSummaries.length === 0);
  const generationProfileId =
    normalizedProfileId === "" && defaultNameAllowed
      ? defaultCareerProfileName
      : normalizedProfileId;
  const recordKey = record === null ? "" : `${record.profileId}@${record.version}`;
  const derivationEstimate = useProfileDerivationEstimate(
    capabilities,
    isCanonicalCandidateProfileId(generationProfileId) ? generationProfileId : null,
    fullExtraction,
    recordKey,
  );
  const freshness = useProfileFreshness(
    capabilities,
    workspaceId,
    record !== null && currentOutcome.kind === "reviewed" && record.version === latestVersion
      ? record.profileId
      : null,
    recordKey,
  );
  const evidenceSourceCount = useEvidenceSourceCount(evidence, workspaceId, recordKey);
  const status = projectProfileStatus({
    outcome: currentOutcome,
    draftIssues,
    version: record?.version ?? null,
    freshness,
  });

  useEffect(() => {
    onPendingChange?.(workspaceId, busy);
  }, [busy, onPendingChange, workspaceId]);

  // Runs for each new workspace only: a page shown again re-runs its effects, and must not wipe
  // the profile being reviewed or cancel an operation still running.
  const resetWorkspaceRef = useRef<string | null>(null);
  useEffect(() => {
    if (workspaceId.trim() === "" || resetWorkspaceRef.current === workspaceId) return;
    resetWorkspaceRef.current = workspaceId;
    selectionRequestRef.current += 1;
    catalogChoiceRef.current = null;
    setCatalogChoice("");
    setCatalogProfiles([]);
    setCatalogWorkspaceId(null);
    setSavedSummaries([]);
    setSavedSummariesWorkspaceId(null);
    autoloadedWorkspaceRef.current = null;
    setProfileId("");
    setLoadedProfileId(null);
    setHistory([]);
    setRecord(null);
    setDraftFacts([]);
    setDraftIssues([]);
    setProviderTransmissionApproved(false);
    setBusyState(false);
    setStatusMessage("");
    setErrorMessage(null);
  }, [workspaceId]);

  useEffect(() => {
    const listCatalog = capabilities.listReviewedCanonicalCandidateProfiles;
    if (!available || listCatalog === undefined || workspaceId.trim() === "") {
      setCatalogProfiles([]);
      setCatalogWorkspaceId(null);
      setCatalogLoading(false);
      setCatalogError(null);
      return;
    }
    const epoch = catalogEpoch;
    const request = ++catalogRequestRef.current;
    let active = true;
    setCatalogLoading(true);
    setCatalogError(null);
    setCatalogWorkspaceId(null);
    void listCatalog(workspaceId)
      .then((value) => parseReviewedCanonicalCandidateProfileCatalogResult(value, workspaceId))
      .then((catalog) => {
        if (!active || request !== catalogRequestRef.current || epoch !== catalogEpochRef.current)
          return;
        const selectedChoice = catalogChoiceRef.current;
        if (
          selectedChoice !== null &&
          findReviewedCanonicalCandidateProfileChoice(selectedChoice, catalog.profiles) ===
            undefined
        ) {
          catalogChoiceRef.current = null;
          setCatalogChoice("");
          if (
            selectedProfileRef.current !== null &&
            `${selectedProfileRef.current.profileId}@${selectedProfileRef.current.version}` ===
              selectedChoice
          ) {
            onSelectionChangeRef.current(null);
          }
        }
        setCatalogProfiles(catalog.profiles);
        setCatalogWorkspaceId(catalog.workspaceId);
        setCatalogLoading(false);
      })
      .catch(() => {
        if (!active || request !== catalogRequestRef.current || epoch !== catalogEpochRef.current)
          return;
        setCatalogLoading(false);
        setCatalogError(t`Could not load reviewed profiles. Refresh to try again.`);
      });
    return () => {
      active = false;
    };
  }, [available, workspaceId, capabilities.listReviewedCanonicalCandidateProfiles, catalogEpoch]);

  const listSummaries = capabilities.listCanonicalCandidateProfileSummaries;
  useEffect(() => {
    if (!available || listSummaries === undefined || workspaceId.trim() === "") return;
    const request = ++summariesRequestRef.current;
    const epoch = catalogEpoch;
    let active = true;
    void listSummaries(workspaceId)
      .then((summaries) => {
        if (!active || request !== summariesRequestRef.current || epoch !== catalogEpochRef.current)
          return;
        setSavedSummaries(Array.isArray(summaries) ? summaries : []);
        setSavedSummariesWorkspaceId(workspaceId);
      })
      .catch(() => {
        // Saved profiles are a convenience; loading by name still works.
      });
    return () => {
      active = false;
    };
  }, [available, workspaceId, listSummaries, catalogEpoch]);

  useEffect(() => {
    if (savedSummariesWorkspaceId !== workspaceId || autoloadedWorkspaceRef.current === workspaceId)
      return;
    if (busy) return;
    autoloadedWorkspaceRef.current = workspaceId;
    const candidate = defaultProfileToAutoload(savedSummaries, profileId, loadedProfileId);
    if (candidate !== undefined) loadSavedProfileRef.current?.(candidate);
  }, [savedSummaries, savedSummariesWorkspaceId, workspaceId, busy, profileId, loadedProfileId]);

  // The simple path rebuilds the profile on its own once the person agreed to send (#3599).
  const deriveRef = useRef<((approvedNow?: boolean) => void) | null>(null);
  const rebuildForPerson = useCallback(() => deriveRef.current?.(true), []);
  const { preference: displayPreference } = useDisplayPreference();
  useAutoRebuild(
    {
      enabled:
        redakloopDecides(displayPreference.mode, "profile-build") &&
        !busy &&
        !fixtureMode &&
        isCanonicalCandidateProfileId(generationProfileId),
      primaryAction: status.primaryAction,
      outcomeKind: currentOutcome.kind,
      sourceCount: evidenceSourceCount,
      fullExtraction,
      estimatedHighUsd:
        derivationEstimate === undefined
          ? undefined
          : (derivationEstimate.estimatedUsd?.high ?? null),
      provider: providerCompany,
      versionKey: recordKey,
    },
    capabilities.getTransmissionGrant,
    rebuildForPerson,
  );

  if (!available) return null;

  // A hidden page runs no effects, so busy changes are reported as they happen: a generation that
  // ends while the person is on another page frees the workspace at once.
  const setBusy = (value: boolean): void => {
    setBusyState(value);
    onPendingChangeRef.current?.(workspaceIdRef.current, value);
  };

  const applyRecord = (nextRecord: CanonicalCandidateProfileRecordResult): void => {
    setRecord(nextRecord);
    setDraftFacts(nextRecord.facts);
    setDraftIssues(nextRecord.issues);
    onSelectionChange(candidateProfileSelectionForRecord(nextRecord));
  };

  const withBusy = async (
    operation: () => Promise<CanonicalCandidateProfileRecordResult | null>,
    pendingMessage = t`Working on your profile…`,
  ): Promise<void> => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(pendingMessage);
    try {
      const result = await operation();
      setStatusMessage(projectCanonicalCandidateProfileOperationResult(result).message);
    } catch (reason: unknown) {
      if (isCanonicalCandidateProfileGenerationCancelled(reason)) {
        setStatusMessage(safeCanonicalCandidateProfileFeedback(reason));
      } else {
        setErrorMessage(safeCanonicalCandidateProfileFeedback(reason));
        setStatusMessage(t`The operation did not complete. No new profile version was confirmed.`);
      }
    } finally {
      setBusy(false);
    }
  };

  const refresh = async (
    id: string,
    version?: number,
  ): Promise<CanonicalCandidateProfileRecordResult | null> => {
    const listing: CanonicalCandidateProfileListResult =
      await capabilities.listCanonicalCandidateProfileVersions(id);
    setHistory(listing.versions);
    const targetVersion = version ?? listing.versions.at(-1)?.version;
    if (targetVersion === undefined) {
      setLoadedProfileId(id);
      setRecord(null);
      setDraftFacts([]);
      setDraftIssues([]);
      onSelectionChange(null);
      return null;
    }
    const nextRecord = await capabilities.getCanonicalCandidateProfile(id, targetVersion);
    setLoadedProfileId(id);
    applyRecord(nextRecord);
    return nextRecord;
  };

  const refreshCatalog = (): void => {
    if (capabilities.listReviewedCanonicalCandidateProfiles !== undefined) {
      setCatalogEpoch((epoch) => epoch + 1);
    }
  };

  const selectReviewedProfile = async (choice: string): Promise<void> => {
    const summary = findReviewedCanonicalCandidateProfileChoice(choice, catalogProfiles);
    if (summary === undefined || catalogWorkspaceId !== workspaceId) return;
    const request = ++selectionRequestRef.current;
    const selectedWorkspaceId = workspaceId;
    const current = (): boolean =>
      request === selectionRequestRef.current && workspaceIdRef.current === selectedWorkspaceId;
    catalogChoiceRef.current = reviewedCanonicalCandidateProfileChoice(summary);
    setCatalogChoice(choice);
    setProfileId(summary.profileId);
    setProviderTransmissionApproved(false);
    setStatusMessage(t`Loading the selected reviewed profile locally…`);
    setErrorMessage(null);
    setLoadedProfileId(null);
    setHistory([]);
    setRecord(null);
    setDraftFacts([]);
    setDraftIssues([]);
    onSelectionChange(null);
    setBusy(true);
    try {
      const listing = await capabilities.listCanonicalCandidateProfileVersions(summary.profileId);
      if (!current()) return;
      if (
        listing.workspaceId !== selectedWorkspaceId ||
        listing.profileId !== summary.profileId ||
        !listing.versions.some((entry) => entry.version === summary.version)
      ) {
        throw new Error("catalog selection mismatch");
      }
      const selected = await capabilities.getCanonicalCandidateProfile(
        summary.profileId,
        summary.version,
      );
      if (!current()) return;
      if (
        selected.workspaceId !== selectedWorkspaceId ||
        selected.profileId !== summary.profileId ||
        selected.version !== summary.version ||
        !canSelectReviewedCanonicalCandidateProfile(selected)
      ) {
        throw new Error("catalog selection mismatch");
      }
      setHistory(listing.versions);
      setLoadedProfileId(summary.profileId);
      applyRecord(selected);
      setStatusMessage(t`Now using reviewed version ${summary.version}.`);
    } catch {
      if (!current()) return;
      catalogChoiceRef.current = null;
      setCatalogChoice("");
      setLoadedProfileId(null);
      setHistory([]);
      setRecord(null);
      setDraftFacts([]);
      setDraftIssues([]);
      onSelectionChange(null);
      setStatusMessage("");
      setErrorMessage(
        t`Could not load that reviewed profile version. Choose it again or load by name.`,
      );
    } finally {
      if (current()) {
        setBusy(false);
      }
    }
  };

  const loadSavedProfile = (summary: SavedCanonicalCandidateProfileSummary): void => {
    const request = ++selectionRequestRef.current;
    const selectedWorkspaceId = workspaceId;
    const current = (): boolean =>
      request === selectionRequestRef.current && workspaceIdRef.current === selectedWorkspaceId;
    const id = summary.profileId;
    catalogChoiceRef.current = null;
    setCatalogChoice("");
    setProfileId(id);
    setProviderTransmissionApproved(false);
    setStatusMessage(t`Loading the saved profile locally…`);
    setErrorMessage(null);
    setLoadedProfileId(null);
    setHistory([]);
    setRecord(null);
    setDraftFacts([]);
    setDraftIssues([]);
    onSelectionChange(null);
    setBusy(true);
    void (async () => {
      try {
        const listing = await capabilities.listCanonicalCandidateProfileVersions(id);
        if (!current()) return;
        const targetVersion = listing.versions.at(-1)?.version;
        if (
          listing.workspaceId !== selectedWorkspaceId ||
          listing.profileId !== id ||
          targetVersion === undefined
        ) {
          throw new Error("saved profile mismatch");
        }
        const loaded = await capabilities.getCanonicalCandidateProfile(id, targetVersion);
        if (!current()) return;
        if (
          loaded.workspaceId !== selectedWorkspaceId ||
          loaded.profileId !== id ||
          loaded.version !== targetVersion
        ) {
          throw new Error("saved profile mismatch");
        }
        setHistory(listing.versions);
        setLoadedProfileId(id);
        applyRecord(loaded);
        // Opening a saved profile is not news: the status line stays for what the person did.
        setStatusMessage("");
      } catch {
        if (!current()) return;
        setLoadedProfileId(null);
        setHistory([]);
        setRecord(null);
        setDraftFacts([]);
        setDraftIssues([]);
        onSelectionChange(null);
        setStatusMessage("");
        setErrorMessage(t`Could not load that saved profile. Choose it again or load by name.`);
      } finally {
        if (current()) setBusy(false);
      }
    })();
  };
  loadSavedProfileRef.current = loadSavedProfile;

  const loadLatest = (): void => {
    if (!isCanonicalCandidateProfileId(normalizedProfileId)) {
      setErrorMessage(t`Enter a valid opaque profile ID.`);
      return;
    }
    selectionRequestRef.current += 1;
    catalogChoiceRef.current = null;
    setCatalogChoice("");
    void withBusy(() => refresh(normalizedProfileId));
  };

  const loadVersion = (version: number): void => {
    if (loadedProfileId === null || !Number.isSafeInteger(version) || version < 1) return;
    catalogChoiceRef.current = null;
    setCatalogChoice("");
    void withBusy(async () => {
      const nextRecord = await capabilities.getCanonicalCandidateProfile(loadedProfileId, version);
      applyRecord(nextRecord);
      return nextRecord;
    });
  };

  /** `approvedNow` is set when the person pressed Send on the Rebuild card, which is the approval. */
  const derive = (approvedNow = false): void => {
    const generatingProfileId = generationProfileId;
    if (
      !isCanonicalCandidateProfileId(generatingProfileId) ||
      !(providerTransmissionApproved || approvedNow)
    )
      return;
    if (generatingProfileId !== profileId) setProfileId(generatingProfileId);
    setProviderTransmissionApproved(false);
    setFullExtraction(false);
    setSourceReuse(null);
    generatingProfileIdRef.current = generatingProfileId;
    setGenerationProgress(undefined);
    setCancelRequested(false);
    const startedAt = Date.now();
    const generationWorkspaceId = workspaceId;
    const report = (generation: ProfileGenerationActivity | null): void =>
      onGenerationChangeRef.current?.(generationWorkspaceId, generation);
    setGenerationStartedAt(startedAt);
    report({ startedAt });
    // Polled from here rather than from an effect, so progress keeps arriving while the person is
    // on another page and the page shows the current count when they return.
    const getProgress = capabilities.getCanonicalCandidateProfileProgress;
    let polling = true;
    let shownProgress: ProfileGenerationProgressState | undefined;
    const timer =
      getProgress === undefined
        ? undefined
        : setInterval(() => {
            void getProgress(generatingProfileId)
              .then((progress) => {
                if (!polling || !progress.active) return;
                const next = nextProfileGenerationProgress(shownProgress, progress);
                if (next === shownProgress) return;
                shownProgress = next;
                setGenerationProgress(next);
                report(next === undefined ? { startedAt } : { startedAt, progress: next });
              })
              .catch(() => {
                // Progress is advisory; a missed poll never fails the generation itself.
              });
          }, generationProgressPollMs);
    void withBusy(async () => {
      try {
        const derived = await capabilities.deriveCanonicalCandidateProfile({
          profileId: generatingProfileId,
          providerTransmissionApproved: true,
          ...(fullExtraction ? { fullExtraction: true } : {}),
        });
        if (derived.reusedSourceCount !== undefined && derived.extractedSourceCount !== undefined) {
          setSourceReuse({
            profileId: derived.profileId,
            version: derived.version,
            reused: derived.reusedSourceCount,
            extracted: derived.extractedSourceCount,
            ...(derived.derivationUsage === undefined ? {} : { usage: derived.derivationUsage }),
          });
        }
        const refreshed = await refresh(generatingProfileId, derived.version);
        refreshCatalog();
        return refreshed;
      } finally {
        polling = false;
        if (timer !== undefined) clearInterval(timer);
        setGenerationStartedAt(null);
        setGenerationProgress(undefined);
        setCancelRequested(false);
        report(null);
      }
    }, t`Generating profile…`);
  };

  deriveRef.current = derive;

  const cancelGeneration = (): void => {
    const cancel = capabilities.cancelCanonicalCandidateProfileGeneration;
    if (cancel === undefined || cancelRequested) return;
    setCancelRequested(true);
    void cancel(generatingProfileIdRef.current).catch(() => {
      // The generation keeps running; let the candidate try again.
      setCancelRequested(false);
    });
  };

  // An accepted suggestion saved a new version: show it, as a save does.
  suggestionSavedRef.current = () => {
    if (loadedProfileId === null) return;
    const id = loadedProfileId;
    void withBusy(async () => {
      const refreshed = await refresh(id);
      refreshCatalog();
      return refreshed;
    });
  };

  const save = (): void => {
    if (!editable || record === null) return;
    void withBusy(async () => {
      const nextRecord = await capabilities.editCanonicalCandidateProfile({
        profileId: record.profileId,
        expectedVersion: record.version,
        patch: {
          facts: draftFacts,
          issues: draftIssues,
        },
      });
      const refreshed = await refresh(record.profileId, nextRecord.version);
      refreshCatalog();
      return refreshed;
    });
  };

  const keepOpenPoints = !showEverything;
  // Finishing never starts the accomplishment list (#3626): a build can make many model calls on a
  // large profile, so it waits for the person's own click in the Accomplishments section, where its
  // price is shown.
  const listsAccomplishments = false;
  // One click finishes: save the draft when it changed, then mark it reviewed.
  const finish = (): void => {
    if (!editable || record === null) return;
    void withBusy(async () => {
      const reviewed = await finishProfileReview(
        { record, draftFacts, draftIssues, keepOpenPoints },
        {
          edit: capabilities.editCanonicalCandidateProfile,
          review: capabilities.reviewCanonicalCandidateProfile,
        },
      );
      const refreshed = await refresh(record.profileId, reviewed.version);
      refreshCatalog();
      return refreshed;
    }, t`Finishing your profile…`);
  };

  const loading = busy && generationStartedAt === null && record === null;
  const sendsFromTop = status.primaryAction === "generate" || status.primaryAction === "update";
  const generationAction = (mode: "generate" | "update") => (
    <>
      {fixtureMode ? null : <ProfileDerivationEstimateNote estimate={derivationEstimate} />}
      <ProfileGenerationAction
        outcome={currentOutcome}
        mode={mode}
        profileIdValid={isCanonicalCandidateProfileId(generationProfileId)}
        providerTransmissionApproved={providerTransmissionApproved}
        busy={busy}
        generating={generationStartedAt !== null}
        sourceCount={evidenceSourceCount}
        providerName={
          providerCompany === undefined ? undefined : providerDisplayName(providerCompany)
        }
        fixtureMode={fixtureMode}
        onApprovalChange={setProviderTransmissionApproved}
        onDerive={() => derive()}
      />
    </>
  );
  const rebuildCard = (label?: string) => (
    <ProfileRebuildCard
      {...(label === undefined ? {} : { label })}
      busy={busy}
      generating={generationStartedAt !== null}
      disabled={!isCanonicalCandidateProfileId(generationProfileId)}
      sourceCount={evidenceSourceCount}
      providerName={
        providerCompany === undefined ? undefined : providerDisplayName(providerCompany)
      }
      fixtureMode={fixtureMode}
      fullExtraction={fullExtraction}
      estimate={
        fixtureMode ? null : <ProfileDerivationEstimateNote estimate={derivationEstimate} />
      }
      onFullExtractionChange={setFullExtraction}
      onRebuild={() => derive(true)}
    />
  );
  const openReview = (): void =>
    focusProfileSection(status.issueCount > 0 ? "profile-issues-title" : "profile-facts-title");
  const topFinish =
    record === null || status.primaryAction !== "review"
      ? null
      : projectProfileFinish({
          record,
          draftFacts,
          draftIssues,
          editable,
          keepOpenPoints,
          listsAccomplishments,
        });

  return (
    <section className="panel profile-panel" aria-labelledby="canonical-profile-title">
      <ProfileStatusSummary
        titleId="canonical-profile-title"
        status={status}
        loading={loading}
        selected={selectedThisRecord}
      >
        {loading ? null : sendsFromTop ? (
          status.primaryAction === "update" ? (
            rebuildCard(t`Update profile…`)
          ) : (
            generationAction("generate")
          )
        ) : topFinish !== null ? (
          <ProfileFinishBox
            finish={topFinish}
            busy={busy}
            onFinish={finish}
            onShowPoints={openReview}
          />
        ) : null}
      </ProfileStatusSummary>
      {/* The status line already says what the outcome means; only causes and guidance remain. */}
      {outcomeFeedbackShown &&
      (isProfileOutcomeCallout(currentOutcome) || currentOutcome.failureReasons.length > 0) ? (
        <ProfileOutcomeFeedback outcome={currentOutcome} showMessage={false} />
      ) : null}
      {!busy &&
      sourceReuse !== null &&
      record !== null &&
      record.profileId === sourceReuse.profileId &&
      record.version === sourceReuse.version ? (
        <p className="profile-note">
          {profileSourceReuseSummary(sourceReuse.reused, sourceReuse.extracted)}
          {sourceReuse.usage === undefined
            ? null
            : ` ${profileDerivationUsageSummary(sourceReuse.usage)}`}
        </p>
      ) : null}
      <div
        className={
          busy && generationStartedAt === null ? "profile-status boot-loading" : "profile-status"
        }
        role="status"
        aria-live="polite"
      >
        {generationStartedAt === null ? (
          statusText
        ) : (
          <ProfileGenerationProgress
            startedAt={generationStartedAt}
            {...(generationProgress === undefined ? {} : { progress: generationProgress })}
          />
        )}
      </div>
      {generationStartedAt === null ||
      capabilities.cancelCanonicalCandidateProfileGeneration === undefined ? null : (
        <ProfileGenerationCancel cancelling={cancelRequested} onCancel={cancelGeneration} />
      )}
      {errorMessage === null ? null : (
        <div className="error-banner profile-error" role="alert">
          <p>{errorMessage}</p>
        </div>
      )}
      {factUsage.error === null ? null : (
        <p className="profile-usage-error" role="alert">
          {factUsage.error}
        </p>
      )}
      {record === null ? null : (
        <ProfileFactSuggestions
          state={factSuggestions}
          facts={record.facts}
          unnamedProjects={unnamedProjectCount(record.facts)}
          disabled={busy || draftFacts !== record.facts || draftIssues !== record.issues}
        />
      )}
      {record === null ? null : record.status === "reviewed" && !showEverything ? (
        <DisplayFold className="profile-reviewed-facts">
          <summary>
            {t`Facts and issues of this version`}
            <span className="profile-group-count"> · {factCountLabel(record.facts.length)}</span>
          </summary>
          <ProfileDetails
            key={`${record.profileId}@${record.version}`}
            record={record}
            draftFacts={draftFacts}
            draftIssues={draftIssues}
            editable={editable}
            busy={busy}
            failureRecorded={currentOutcome.kind === "extraction-failure"}
            usage={factUsage.controls ?? undefined}
            onFactValueChange={(factId, value) =>
              setDraftFacts((facts) =>
                facts.map((fact) => (fact.id === factId ? { ...fact, value } : fact)),
              )
            }
            onRemoveFact={(factId) =>
              setDraftFacts((facts) => facts.filter((fact) => fact.id !== factId))
            }
            onIssueStatusChange={(issueId, nextStatus) =>
              setDraftIssues((issues) =>
                issues.map((issue) =>
                  issue.id === issueId ? { ...issue, status: nextStatus } : issue,
                ),
              )
            }
            onSave={save}
            onFinish={finish}
            listsAccomplishments={listsAccomplishments}
          />
        </DisplayFold>
      ) : (
        <ProfileDetails
          key={`${record.profileId}@${record.version}`}
          record={record}
          draftFacts={draftFacts}
          draftIssues={draftIssues}
          editable={editable}
          busy={busy}
          failureRecorded={currentOutcome.kind === "extraction-failure"}
          usage={factUsage.controls ?? undefined}
          onFactValueChange={(factId, value) =>
            setDraftFacts((facts) =>
              facts.map((fact) => (fact.id === factId ? { ...fact, value } : fact)),
            )
          }
          onRemoveFact={(factId) =>
            setDraftFacts((facts) => facts.filter((fact) => fact.id !== factId))
          }
          onIssueStatusChange={(issueId, nextStatus) =>
            setDraftIssues((issues) =>
              issues.map((issue) =>
                issue.id === issueId ? { ...issue, status: nextStatus } : issue,
              ),
            )
          }
          onSave={save}
          onFinish={finish}
          listsAccomplishments={listsAccomplishments}
        />
      )}
      {record === null || capabilities.ledger === undefined ? null : (
        <ProfileLedger
          capabilities={capabilities.ledger}
          workspaceId={workspaceId}
          profileId={record.profileId}
          facts={record.facts}
          reviewed={record.status === "reviewed"}
          profileVersion={record.version}
        />
      )}
      <DisplayFold className="profile-more">
        <summary>
          {t`More options`}
          <span className="profile-group-count"> · {t`other profiles, versions, rebuild`}</span>
        </summary>
        <div className="profile-more-body">
          <div className="profile-controls">
            <label className="profile-id-label">
              <span>{t`Profile name`}</span>
              <input
                type="text"
                value={profileId}
                maxLength={maximumProfileIdLength}
                pattern={profileIdPattern.source}
                autoComplete="off"
                disabled={busy}
                aria-label={t`Profile name`}
                placeholder={t`e.g. account-executive-cv`}
                aria-describedby="profile-id-hint"
                onChange={(event) => {
                  const next = event.target.value;
                  if (
                    next === "" ||
                    (next.length <= maximumProfileIdLength && profileIdPattern.test(next))
                  ) {
                    selectionRequestRef.current += 1;
                    catalogChoiceRef.current = null;
                    setCatalogChoice("");
                    setProviderTransmissionApproved((approved) =>
                      candidateProfileApprovalAfterIdChange(approved, profileId, next),
                    );
                    setProfileId(next);
                    setStatusMessage("");
                    setErrorMessage(null);
                    if (loadedProfileId !== next) {
                      setLoadedProfileId(null);
                      setHistory([]);
                      setRecord(null);
                      setDraftFacts([]);
                      setDraftIssues([]);
                      onSelectionChange(null);
                    }
                  }
                }}
              />
            </label>
            <button
              className="button button-outline"
              type="button"
              disabled={busy || !isCanonicalCandidateProfileId(normalizedProfileId)}
              onClick={loadLatest}
            >{t`Load latest`}</button>
            <p
              className="field-hint"
              id="profile-id-hint"
            >{t`Choose a name for this profile: letters, digits, dots, dashes, or underscores. Approval applies to this name only.`}</p>
          </div>
          {savedSummariesWorkspaceId !== workspaceId ? null : (
            <SavedProfilePicker
              summaries={savedSummaries}
              currentName={normalizedProfileId}
              disabled={busy}
              onChoose={loadSavedProfile}
            />
          )}
          {capabilities.listReviewedCanonicalCandidateProfiles === undefined ? null : (
            <div className="profile-catalog-picker">
              <label htmlFor="reviewed-profile-catalog">{t`Existing reviewed profiles`}</label>
              <div className="profile-catalog-controls">
                <select
                  id="reviewed-profile-catalog"
                  aria-label={t`Existing reviewed profiles`}
                  value={catalogChoice}
                  disabled={busy || catalogLoading}
                  onChange={(event) => {
                    const choice = event.target.value;
                    if (choice === "") {
                      selectionRequestRef.current += 1;
                      catalogChoiceRef.current = null;
                      setCatalogChoice("");
                      setProviderTransmissionApproved(false);
                      setLoadedProfileId(null);
                      setHistory([]);
                      setRecord(null);
                      setDraftFacts([]);
                      setDraftIssues([]);
                      onSelectionChange(null);
                      setStatusMessage("");
                      setErrorMessage(null);
                      return;
                    }
                    void selectReviewedProfile(choice);
                  }}
                >
                  <option value="">{t`Choose a reviewed profile…`}</option>
                  {(catalogWorkspaceId === workspaceId ? catalogProfiles : []).map((profile) => {
                    const choice = reviewedCanonicalCandidateProfileChoice(profile);
                    return (
                      <option key={choice} value={choice}>
                        {profile.profileId} {t`· v`}
                        {profile.version}
                      </option>
                    );
                  })}
                </select>
                <button
                  className="button button-outline"
                  type="button"
                  disabled={busy || catalogLoading}
                  onClick={() => setCatalogEpoch((epoch) => epoch + 1)}
                >{t`Refresh`}</button>
              </div>
              {catalogLoading ? <p role="status">{t`Loading reviewed profiles…`}</p> : null}
              {catalogError === null ? null : (
                <p className="profile-error" role="alert">
                  {catalogError}
                </p>
              )}
              <p className="profile-note">{t`Source compatibility is checked again before starting a review.`}</p>
              {!catalogLoading &&
              catalogError === null &&
              catalogWorkspaceId === workspaceId &&
              catalogProfiles.length === 0 ? (
                <p className="profile-empty">{t`No reviewed profiles are available in this workspace.`}</p>
              ) : null}
            </div>
          )}
          <ProfileVersionHistory
            history={history}
            version={record?.version ?? null}
            disabled={busy || loadedProfileId === null}
            onChoose={loadVersion}
          />
          {record === null ? null : <ProfileVersionDetails record={record} history={history} />}
          {sendsFromTop || loading
            ? null
            : record === null
              ? generationAction("generate")
              : rebuildCard()}
        </div>
      </DisplayFold>
    </section>
  );
}
