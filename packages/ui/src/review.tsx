import { plural, t } from "@lingui/core/macro";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { LedgerEntryView } from "./accomplishment-ledger-contract.js";
import type { ApplicationJobResult } from "./application-job-contract.js";
import {
  ApplicationJobStep,
  ApplicationStepsView,
  JobDescriptionInputs,
} from "./application-steps.js";
import { applicationStepStates, jobStepOffersExtraction } from "./application-steps-model.js";
import { approvalAttemptNeedsGate, useApprovalGateFocus } from "./approval-gate-focus.js";
import { approvalReadinessForArtifact, approvalReadinessGuidance } from "./approval-readiness.js";
import {
  approvalReadinessNextStep,
  decidedBlockingFindings,
} from "./approval-readiness-next-step.js";
import { approvalSetAside, draftChangedByPerson } from "./approval-set-aside-model.js";
import { AutopilotToggle } from "./autopilot-toggle.js";
import { BrandMark } from "./brand-mark.js";
import { CompareSplitHandle, useCompareSplit } from "./compare-split.js";
import { countedNouns } from "./counted-nouns.js";
import { relevanceScope } from "./coverage-kinds.js";
import { RequirementCoveragePanel } from "./coverage-panel.js";
import { DisplayFold, useDisplayFold } from "./display-fold.js";
import { useDisplayPreference } from "./display-preference.js";
import { savingEditsBlocker, useDraftEditBuffer } from "./draft-edit-buffer.js";
import { BlockRedline, type DraftBlockPair, pairDraftSections } from "./draft-redline.js";
import { DraftVersionActions } from "./draft-version-actions.js";
import { DraftWidthHandle, draftWidthStyle, useDraftWidth } from "./draft-width.js";
import {
  chosenRunAllowsAction,
  chosenRunRefusal,
  earlierRunAllowsAction,
  earlierRunRefusal,
  isChosenEarlierRun,
} from "./earlier-run.js";
import { EarlierRunNotice } from "./earlier-run-view.js";
import { formatElapsedDuration } from "./elapsed-duration.js";
import { ExportPreviewDialog } from "./export-preview.js";
import {
  defaultExportTemplate,
  type ExportTemplate,
  exportTemplateApplicationKey,
} from "./export-template.js";
import { useExportTemplate } from "./export-template-picker.js";
import { extraRoundLabel } from "./extra-round.js";
import {
  ACCEPT_UNAVAILABLE_NOTE,
  ACCEPTED_WITHOUT_REVISION_NUDGE,
  acceptedWithoutRevision,
  acceptUnavailable,
  BULK_ACCEPT_SKIPS_WORD_MATCH_NOTE,
  bulkBlockingSkipNote,
  bulkDecisionTargetsForDecision,
  bulkWordMatchWarning,
} from "./finding-decision-help.js";
import {
  FindingDecisionHint,
  findingAcceptGuardId,
  findingDecisionHintId,
} from "./finding-decision-hint.js";
import {
  FindingDecisionButton,
  FindingDecisionState,
  otherUndecidedBlocking,
  recordedDecisionLabels,
  SELF_CORRECTED_REASON,
  waitingFindingStatus,
} from "./finding-decision-state.js";
import { findingProgressLine } from "./finding-progress.js";
import { findingTitle } from "./finding-title.js";
import { type DownloadFindingsReport, FindingsReportDownload } from "./findings-report-download.js";
import {
  executionLine,
  footerRunningRound,
  type SentRevisionDirection,
  sentRevisionDirection,
} from "./footer-running-round.js";
import { useHelpSection } from "./help-context.js";
import {
  requestApplicationPanel,
  useExportPreview,
  useHasApplicationPanel,
} from "./host-panels.js";
import { JobCopyActions, JobDescriptionPanel } from "./job-description-panel.js";
import {
  briefOperationsOf,
  JobRequirementsExtraction,
  type JobRequirementsExtractionBinding,
  runJobRequirementsExtraction,
} from "./job-requirements-extraction.js";
import { changeMarksUnavailable, KeptVersionNote } from "./kept-version.js";
import {
  isConfirmedCoverageGap,
  knownGapReadinessOverride,
  MARK_KNOWN_GAPS_NOTE,
  markKnownGapsLabel,
  pendingConfirmedGapIds,
} from "./known-gaps.js";
import {
  type ExportFormat,
  exportFormatLabels,
  type FindingDecision,
  type IndependentReviewView,
  isUnresolvedFinding,
  type ProviderFailureView,
  type ReviewAction,
  type ReviewArtifact,
  type ReviewFinding,
  type ReviewScreenState,
  reviewFindingSummary,
  revisionClosed,
  roundLimitRecoveryRequired,
} from "./model.js";
import {
  type NewApplicationDraft,
  type NewApplicationJob,
  replaceJobDraft,
} from "./new-application-model.js";
import { NewReviewOffer } from "./new-review-offer.js";
import { OpportunityBriefReviewAction } from "./opportunity-brief-review.js";
import { useStackedReview, useStackedReviewStartsAtTop } from "./phone-layout.js";
import { ReviewProfileSuggestionsPrompt } from "./profile-fact-suggestions.js";
import { plainLedgerText } from "./profile-ledger-model.js";
import { findingAccomplishmentLine } from "./profile-ledger-near.js";
import {
  automaticRetryLine,
  noRetryLine,
  ProviderFailureStopButton,
  providerFailureHeadline,
  providerRecoveryEyebrow,
  providerRecoveryKind,
  ServiceCreditLine,
} from "./provider-recovery.js";
import type { ProviderSignInReadiness } from "./provider-sign-in-readiness.js";
import { formatReadinessBlockers } from "./readiness-blocker-groups.js";
import { ReplaceJobDialog } from "./replace-job-dialog.js";
import {
  type ReviewAccomplishments,
  ReviewAccomplishmentsPanel,
} from "./review-accomplishments.js";
import {
  addedLineAnchor,
  addedLinePlaces,
  additionIdForEntry,
  jobHeaderOf,
  similarDraftLine,
} from "./review-added-line.js";
import { reviewChord } from "./review-chords.js";
import type { PendingReviewAction } from "./review-dispatch.js";
import { reviewEndBox, reviewEndBoxListsGaps, reviewEndBoxText } from "./review-end-box.js";
import { ReviewEndBoxView } from "./review-end-box-view.js";
import {
  compactReadinessBlockers,
  footerBlocker,
  MISSING_EXPORT_LABEL,
  ReviewFooter,
  revisionUnavailableReason,
} from "./review-footer.js";
import { noDraftGuidance } from "./review-no-draft.js";
import { PanelToggle, RunTimeline, useCollapsedReviewPanels } from "./review-panels.js";
import { reviewRunEnding } from "./review-run-ending.js";
import {
  canStartNewReview,
  hostRetrying,
  inProgressStatus,
  notIndexedRetrievalText,
  reviewFinished,
  reviewInProgress,
  uncritiquedStatus,
} from "./review-run-status.js";
import { ReviewStatusChip, shownQueueFilters } from "./review-status.js";
import {
  availableReviewWorkTab,
  coverageTabLabel,
  defaultReviewWorkTab,
  findingsTabLabel,
  jobTabLabel,
  nextStepLine,
  nextStepTarget,
  ReviewWorkTabs,
  reviewWorkPanelProps,
  reviewWorkTabDomId,
  useReviewWorkTab,
} from "./review-work-tabs.js";
import { sendRevisionRequest } from "./revision-direction.js";
import {
  type ChooseRunDraft,
  type LoadRunForComparison,
  RunComparisonView,
  type SaveMarkdownFile,
  useRunComparison,
} from "./run-comparison.js";
import { comparingRunsBlocker, type RunComparisonState } from "./run-comparison-model.js";
import { runCostLabel } from "./run-cost.js";
import {
  nextStepOpensRunDetails,
  policyChecksumLabel,
  RunDetailsButton,
  RunDetailsDrawer,
  RunTrustWarning,
  runDetailsSummary,
} from "./run-details.js";
import type { RunEvidenceModeView } from "./run-evidence-mode.js";
import { runEvidenceModeDisplay } from "./run-evidence-mode-display.js";
import type { LoadRunRequirementEvidence } from "./run-requirement-evidence.js";
import { RunStageTrack } from "./run-stage-track.js";
import type { LoadRunTrace } from "./run-steps.js";
import { RunSwitcher } from "./run-switcher.js";
import { ScreenHint } from "./screen-hint.js";
import { sendVerdict } from "./send-verdict.js";
import { SET_ASIDE_SETTLED_BLOCKER, setAsideReadinessOverride } from "./set-aside-override.js";
import { SetupOption } from "./setup-option.js";
import { SidePanelHandle, SidePanelToggle, useSidePanelWidth } from "./side-panel-width.js";
import { redakloopDecides, takesSimplePath } from "./simple-path.js";
import { useDownloadAfterApproval } from "./simple-path-export.js";
import { type ApplicationNaming, useNameFromReadJob } from "./simple-path-name.js";
import { useAutoAcceptBrief } from "./simple-path-requirements.js";
import { useResumeWhenFree } from "./simple-path-resume.js";
import { type LoadTakenOut, TakenOutList, useTakenOut } from "./simple-path-taken-out.js";
import { StartAdvancedOptions } from "./start-advanced-options.js";
import { revealStartTarget, StartChecklistView, startActionTargets } from "./start-checklist.js";
import {
  type StartActionId,
  startButtonLabel,
  startChecklist,
  startChecklistId,
  startChecklistTooltip,
  startJobCardId,
} from "./start-checklist-model.js";
import {
  type StartCandidateProfile,
  StartConfirmation,
  type StartModelProfiles,
  type StartReviewAction,
  startConfirmationHandlers,
  startConfirmationSummary,
  useStartEvidencePreview,
} from "./start-confirmation.js";
import {
  LatestRequirementsBriefView,
  StartRequirementsSourceView,
  useLatestOpportunity,
  withLatestBriefRefresh,
} from "./start-requirements.js";
import {
  briefReviewActionKey,
  jobRequirementsExtractionId,
  offersRequirementsExtraction,
  requirementRefusalAction,
  reviewedRequirementsSelection,
  startRequirementsChoice,
} from "./start-requirements-model.js";
import { enterIsComposing, submitOnEnter } from "./submit-on-enter.js";
import { ThemeToggle } from "./theme.js";
import { usageLimitText } from "./usage-limit.js";
import { WritingProgress } from "./writing-progress.js";
import { writingSteps } from "./writing-progress-model.js";

interface ReviewWorkspaceProps {
  readonly state: ReviewScreenState;
  readonly onAction: (action: ReviewAction) => void;
  /** Opens one of the application's runs from the run list; `null` returns to the latest run. */
  readonly onOpenRun?: (runId: string | null) => void;
  /** Reads another run for the run comparison without opening it; absent offers no comparison. */
  readonly onLoadRunForComparison?: LoadRunForComparison;
  /** Saves an exported run comparison where the reviewer picks; absent offers no export. */
  readonly onSaveMarkdownFile?: SaveMarkdownFile;
  /** The host downloads exports in the browser instead of writing them to a chosen file. */
  readonly exportsDownload?: boolean;
  /**
   * Uses a run's draft for approval and export, with an optional reason, and opens that run;
   * absent offers no choice in the run comparison.
   */
  readonly onChooseRun?: ChooseRunDraft;
  /** The run comparison to start on; for static rendering in tests. */
  readonly initialRunComparison?: RunComparisonState | null;
  readonly onBulkFindingDecision?: (
    findingIds: readonly string[],
    decision: DirectFindingDecision,
  ) => void;
  /** Overrides every listed confirmed coverage gap with the known-gap reason (#1873). */
  readonly onMarkKnownGaps?: (findingIds: readonly string[]) => void;
  readonly pendingBulkFindingCount?: number | null;
  readonly pendingReviewAction?: PendingReviewAction | null;
  readonly onSelectFiles?: (
    target: "evidence" | "job-description" | "writing-policy" | "writing-policy-override",
  ) => void;
  readonly onAddUrl?: (target: "evidence" | "job-description", url: string) => void;
  /** Lets the Target job description card extract requirements into a draft opportunity brief. */
  readonly jobRequirements?: JobRequirementsExtractionBinding;
  /** Reads the application's job description back for the Job tab; without it there is no tab. */
  readonly onReadJob?: () => Promise<ApplicationJobResult>;
  /** Saves a copy of a job page that has none: read once more, or the pasted text (#2593). */
  readonly onSaveJobCopy?: (text?: string) => Promise<ApplicationJobResult>;
  /**
   * Replaces the application's job: new text, an approved job page or a file. With it, Replace
   * the job description opens a dialog filled with the current one instead of the inline inputs.
   */
  readonly onReplaceJob?: (job: NewApplicationJob) => Promise<void>;
  /** Reads a run's trace for the Steps section of Run details; without it there is none. */
  readonly onLoadRunTrace?: LoadRunTrace;
  /** Saves the run's findings report as a file (#3423); without it there is no Download report. */
  readonly onDownloadFindingsReport?: DownloadFindingsReport;
  /** Reads what the simple path took out of the CV (#3620); without it there is no list. */
  readonly onLoadTakenOut?: LoadTakenOut;
  /** Reads which evidence supports each requirement of a run, for Run details. */
  readonly onLoadRunRequirementEvidence?: LoadRunRequirementEvidence;
  readonly errorMessage?: string | null;
  /** Optional exact-profile gate shared by every new-run trigger. */
  readonly startDisabledReason?: string | null;
  /** Optional native model-settings action shown in the workspace header. */
  readonly modelSettingsAction?: ReactNode;
  /** The career profile a new run pins, for the start confirmation; `null` when none is pinned. */
  readonly startCandidateProfile?: StartCandidateProfile | null;
  /** The model profiles a new run applies, for the tier the start confirmation shows. */
  readonly startModelProfiles?: StartModelProfiles;
  /** Applies a model preset from the start confirmation, as Settings would (#2864). */
  readonly applyModelPreset?: (presetId: string) => Promise<boolean>;
  /** What evidence a new run would send, asked for when the start confirmation opens. */
  readonly previewStartEvidence?: () => Promise<RunEvidenceModeView | null>;
  /** The open application's name, so a job page's site name can give way to the job's title. */
  readonly applicationNaming?: ApplicationNaming | undefined;
  /** Replaces the plain workspace heading, e.g. with one that can be renamed. */
  readonly workspaceTitle?: ReactNode;
  /** Optional workspace navigation shown in the workspace header. */
  readonly workspaceNavigationAction?: ReactNode;
  /** Profile controls rendered in the collecting/setup workspace. */
  readonly profilePanel?: ReactNode;
  /** The "Edit policy" action for the Writing policy setup card. */
  readonly writingPolicyAction?: ReactNode;
  /** Opens Home, where workspace-level setup (provider authentication) lives. */
  readonly onOpenHome?: () => void;
  /** Opens the Settings page, where provider sign-in is. */
  readonly onOpenSettings?: () => void;
  /** Opens the Career profile page, where suggested updates wait (#3168). */
  readonly onOpenProfile?: () => void;
  /** Opens the accomplishments of the career profile closest to a line of the review (#3859). */
  readonly onOpenAccomplishments?: (line: string) => void;
  /** The accomplishment list, shown and corrected under a finding or a draft line (#3869). */
  readonly accomplishments?: ReviewAccomplishments | undefined;
  /** The run pair's provider sign-in as the host's status reads report it, for the checklist. */
  readonly providerSignInReadiness?: ProviderSignInReadiness;
  /**
   * Compact cards for the inputs that have their own screens (career evidence, career profile,
   * workspace settings). When set, the setup screen shows them in place of the full panels and
   * keeps only what starting a review needs.
   */
  readonly setupSummary?: ReactNode;
  /**
   * The application's own model pair choice, shown first in the Review step. It is told to hold
   * while a start is pending or an earlier run is open.
   */
  readonly modelPairChoice?: (disabled: boolean) => ReactNode;
  /** The application's own document language, shown after its model pair; held like it. */
  readonly documentLanguageChoice?: (disabled: boolean) => ReactNode;
  /** The flow strip linking the workspace's other pages, shown above the header. */
  readonly pageNavigation?: ReactNode;
  /** A notice under the run header, such as the request to name the application. */
  readonly headerNotice?: ReactNode;
  /**
   * A panel after the CV: below the setup steps before a run, below the draft once one runs. The
   * CV stays first; the host's extras, such as the prepare panel, follow it.
   */
  readonly afterReview?: ReactNode;
  /** The application a started run belongs to, told to the host's panel in the Start dialog. */
  readonly startApplicationId?: string | null;
  /** The open application's name, repeated on its current setup step. */
  readonly applicationName?: string;
}

const decisionLabels = (): Readonly<Record<FindingDecision, string>> => ({
  pending: t`Pending`,
  accepted: t`Accept`,
  rejected: t`Reject`,
  deferred: t`Defer`,
  overridden: t`Override`,
});

export type FindingQueueFilter = "needs-action" | "blocking" | "warnings" | "resolved";

export interface FindingQueueCounts {
  readonly needsAction: number;
  readonly blocking: number;
  readonly warnings: number;
  readonly resolved: number;
}

export interface InitialFindingQueueState {
  readonly filter: FindingQueueFilter;
  readonly expandedFindingId: string | null;
}

/** The export action; Markdown and Modern, the defaults, are sent without a field. */
export function exportReviewAction(format: ExportFormat, template: ExportTemplate): ReviewAction {
  return {
    type: "export",
    ...(format === "markdown" ? {} : { format }),
    ...(template === defaultExportTemplate ? {} : { template }),
  };
}

export function canExportReview(
  state: Pick<ReviewScreenState, "state" | "reviewComplete">,
  pendingReviewAction: PendingReviewAction | null,
): boolean {
  // An exported run can be exported again, for example after its file was moved or deleted.
  return (
    (state.state === "approved" || state.state === "exported") &&
    state.reviewComplete &&
    pendingReviewAction === null
  );
}

const findingQueueFilters = (): ReadonlyArray<{
  readonly id: FindingQueueFilter;
  readonly label: string;
}> => [
  { id: "needs-action", label: t`Needs action` },
  { id: "blocking", label: t`Blocking` },
  { id: "warnings", label: t`Warnings` },
  { id: "resolved", label: t`Resolved` },
];

export type DirectFindingDecision = Exclude<FindingDecision, "pending" | "overridden">;

const directFindingDecisions: readonly DirectFindingDecision[] = [
  "accepted",
  "rejected",
  "deferred",
];

/** One key, one decision. Bare letters, because deciding is the repetitive act here. */
const findingDecisionKeys: Readonly<
  Record<string, Exclude<FindingDecision, "pending" | "overridden">>
> = {
  a: "accepted",
  r: "rejected",
  d: "deferred",
};

/** One entry in the command palette: an action of this workspace, reachable by its name. */
interface PaletteCommand {
  readonly id: string;
  readonly label: string;
  /** What the command does, or the shortcut it mirrors. */
  readonly note: string;
  /** Why the command cannot run right now, or null when it can. */
  readonly disabledReason: string | null;
  readonly run: () => void;
}

/** Narrows the palette by a plain substring of the command's own words. */
function matchPaletteCommands(
  commands: readonly PaletteCommand[],
  query: string,
): readonly PaletteCommand[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return commands;
  return commands.filter((command) =>
    `${command.label} ${command.note}`.toLowerCase().includes(needle),
  );
}

export function findingQueueCounts(findings: readonly ReviewFinding[]): FindingQueueCounts {
  let needsAction = 0;
  let blocking = 0;
  let warnings = 0;
  let resolved = 0;

  for (const finding of findings) {
    if (!isUnresolvedFinding(finding)) {
      resolved += 1;
    } else if (finding.severity === "error") {
      needsAction += 1;
      blocking += 1;
    } else {
      needsAction += 1;
      warnings += 1;
    }
  }

  return { needsAction, blocking, warnings, resolved };
}

export function defaultFindingQueueFilter(findings: readonly ReviewFinding[]): FindingQueueFilter {
  return findingQueueCounts(findings).needsAction > 0 ? "needs-action" : "resolved";
}

export function filterFindingQueue(
  findings: readonly ReviewFinding[],
  filter: FindingQueueFilter,
): readonly ReviewFinding[] {
  switch (filter) {
    case "needs-action":
      return findings.filter(isUnresolvedFinding);
    case "blocking":
      return findings.filter(
        (finding) => isUnresolvedFinding(finding) && finding.severity === "error",
      );
    case "warnings":
      return findings.filter(
        (finding) => isUnresolvedFinding(finding) && finding.severity === "warning",
      );
    case "resolved":
      return findings.filter((finding) => !isUnresolvedFinding(finding));
  }
}

/** Findings a bulk action may change: unresolved, visible in the active filter, and not already set. */
export function bulkFindingDecisionTargets(
  findings: readonly ReviewFinding[],
  filter: FindingQueueFilter,
  decision: DirectFindingDecision,
): readonly string[] {
  return filterFindingQueue(findings, filter)
    .filter((finding) => isUnresolvedFinding(finding) && finding.decision !== decision)
    .map((finding) => finding.id);
}

export function findingQueueFilterCount(
  counts: FindingQueueCounts,
  filter: FindingQueueFilter,
): number {
  switch (filter) {
    case "needs-action":
      return counts.needsAction;
    case "blocking":
      return counts.blocking;
    case "warnings":
      return counts.warnings;
    case "resolved":
      return counts.resolved;
  }
}

/**
 * Where the queue opens. On the simple path (#3621) it opens on the blocking findings, the ones
 * only the person can settle once autopilot stops; the warnings wait behind their own filter.
 */
export function initialFindingQueueState(
  findings: readonly ReviewFinding[],
  focusBlocking = false,
): InitialFindingQueueState {
  const fallback = defaultFindingQueueFilter(findings);
  const filter =
    focusBlocking && fallback === "needs-action" && findingQueueCounts(findings).blocking > 0
      ? "blocking"
      : fallback;
  return {
    filter,
    expandedFindingId:
      filter === "needs-action" || filter === "blocking"
        ? (filterFindingQueue(findings, filter)[0]?.id ?? null)
        : null,
  };
}

export function nextActionableFindingId(
  findings: readonly ReviewFinding[],
  currentFindingId: string,
): string | null {
  const actionable = findings.filter(isUnresolvedFinding);
  if (actionable.length === 0) return null;

  const currentIndex = findings.findIndex((finding) => finding.id === currentFindingId);
  const following = actionable.filter(
    (finding) =>
      finding.id !== currentFindingId &&
      (currentIndex < 0 ||
        findings.findIndex((candidate) => candidate.id === finding.id) > currentIndex),
  );
  return (
    following[0]?.id ??
    actionable.find((finding) => finding.id !== currentFindingId)?.id ??
    currentFindingId
  );
}

export function findingQueueEmptyMessage(
  filter: FindingQueueFilter,
  counts: FindingQueueCounts,
): string {
  if (filter === "needs-action" && counts.needsAction === 0) {
    return counts.resolved > 0 ? t`All findings are resolved.` : t`No findings need action yet.`;
  }
  if (filter === "blocking" && counts.blocking === 0) return t`No blocking findings need action.`;
  if (filter === "warnings" && counts.warnings === 0) return t`No warnings need action.`;
  if (filter === "resolved" && counts.resolved === 0) return t`No findings have been resolved yet.`;
  return t`No findings match this filter.`;
}

export function isOverrideEditorVisible(
  editingFindingId: string | null,
  findingId: string,
): boolean {
  return editingFindingId === findingId;
}

function findingDomId(prefix: string, findingId: string): string {
  return `${prefix}-${findingId.replace(/[^a-zA-Z0-9_-]/gu, "-")}`;
}

function stateLabel(value: ReviewScreenState["state"]): string {
  return value.replaceAll("-", " ");
}

function LinkIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M10.2 13.8a3.6 3.6 0 0 0 5.1 0l3-3a3.6 3.6 0 1 0-5.1-5.1l-1.2 1.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M13.8 10.2a3.6 3.6 0 0 0-5.1 0l-3 3a3.6 3.6 0 1 0 5.1 5.1l1.2-1.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M8.5 6.5 17 12l-8.5 5.5V6.5Z" fill="currentColor" />
    </svg>
  );
}

/**
 * The row above the spine: the career flow on the left and the workspace-level actions on the
 * right, where Home and the career pages keep them too. The spine stays about the run.
 */
function PageToolbar({
  navigation,
  children,
}: {
  readonly navigation: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="page-toolbar">
      {navigation}
      <div className="page-toolbar-actions">{children}</div>
    </div>
  );
}

/**
 * The rail is a table of contents for the workspace, not a toolbar: four destinations, each
 * one place a reviewer actually goes. It carries no section-in-view state, because the draft
 * and the queue scroll in two independent columns and are almost always both on screen —
 * an "active" mark there would be decoration that lies. `onOpenSources` is null before a run
 * exists, when there is no document, no queue and no traceability to reach.
 */
function SideRail({
  onOpenSources,
  onOpenFindings,
}: {
  readonly onOpenSources: (() => void) | null;
  /** Bring the Findings tab forward and move to the queue. */
  readonly onOpenFindings?: () => void;
}) {
  return (
    <nav className="side-rail" aria-label={t`Workspace sections`}>
      <BrandMark />
      {onOpenSources === null ? null : (
        <>
          <a className="rail-button" href="#artifact-review" title={t`Document — the draft`}>
            <span className="sr-only">{t`Document — the draft`}</span>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
              <rect
                x="4.5"
                y="3"
                width="15"
                height="18"
                rx="2"
                stroke="currentColor"
                strokeWidth="1.6"
              />
              <path
                d="M8.5 8h7M8.5 12h7M8.5 16h4"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </a>
          <button
            className="rail-button"
            type="button"
            title={t`Findings — the queue`}
            onClick={onOpenFindings}
          >
            <span className="sr-only">{t`Findings — the queue`}</span>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
              <path
                d="M4 6h16M4 12h16M4 18h10"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
          <button
            className="rail-button"
            type="button"
            title={t`Sources — claim traceability`}
            onClick={onOpenSources}
          >
            <span className="sr-only">{t`Sources — claim traceability`}</span>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
              <path
                d="M12 4.5 3.8 8.2 12 11.9l8.2-3.7L12 4.5Z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <path
                d="M4.4 12.2 12 15.6l7.6-3.4M4.4 16.1 12 19.5l7.6-3.4"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </>
      )}
      <span className="rail-spacer" />
      <ThemeToggle />
    </nav>
  );
}

/**
 * The approval-gate label for the recorded independence claim.
 *
 * The gate states what the run recorded. A shared lineage that proceeded on a
 * rationale is reported as overridden rather than met, so the checklist never
 * reads as though an independent critique happened when the record says it did
 * not.
 */
function independenceGateLabel(view: IndependentReviewView | null): string {
  if (view === null) return t`Independence claim recorded`;
  if (!view.required) return t`Independent review not required for this run`;
  if (view.lineagesDistinct) return t`Author and critic lineages differ, as claimed`;
  if (view.overrideRationale !== null) {
    return t`Shared lineage overridden on a recorded rationale; critique was not independent`;
  }
  return t`Author and critic share one lineage; critique was not independent`;
}

/** The failed call's step, and its role when another role's call failed that step. */
function failedCallLabel({ step, role }: Pick<ProviderFailureView, "step" | "role">): string {
  const stepRole = step === "critic" ? "critic" : "author";
  return role === stepRole ? step : t`${role} call in the ${step} step`;
}

function retryWaitMs(retryNotBefore: string | null, nowMs: number): number {
  if (retryNotBefore === null) return 0;
  const retryAt = Date.parse(retryNotBefore);
  return Number.isFinite(retryAt) ? Math.max(0, retryAt - nowMs) : 0;
}

function retryWaitLabel(waitMs: number): string {
  const seconds = Math.max(1, Math.ceil(waitMs / 1_000));
  return countedNouns.second(seconds);
}

/**
 * A modal owns the focus ring while it is open: focus moves in, Tab cycles inside it, Escape
 * closes it from anywhere, and focus returns to wherever the reviewer was. One implementation,
 * so the credential dialog and the command palette cannot drift apart.
 */
export function useModalFocusTrap(
  open: boolean,
  dialogRef: RefObject<HTMLElement | null>,
  onClose: () => void,
): void {
  // The close callback is read at event time, so a new closure each render does not
  // re-run the trap and steal focus back to the top of the dialog.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return undefined;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const focusableElements = (): readonly HTMLElement[] =>
      Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [href], select, textarea, summary, [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );

    focusableElements()[0]?.focus();

    const handleDialogKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const elements = focusableElements();
      const first = elements[0];
      const last = elements.at(-1);
      if (first === undefined || last === undefined) return;

      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialogRef.current?.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleDialogKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleDialogKeyDown, true);
      previouslyFocused?.focus();
    };
  }, [dialogRef, open]);
}

// Measuring a textarea needs a layout, and the server render has none.
const useSheetLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function claimSectionTitle(
  artifact: ReviewScreenState["artifact"],
  claimId: string,
): string | null {
  for (const section of artifact.sections) {
    if (section.blocks.some((block) => block.claimIds.includes(claimId))) return section.title;
  }
  return null;
}

function claimBlockId(artifact: ReviewScreenState["artifact"], claimId: string): string | null {
  for (const section of artifact.sections) {
    for (const block of section.blocks) {
      if (block.claimIds.includes(claimId)) return block.id;
    }
  }
  return null;
}

/** A draft line is "sourced" only when every claim it asserts links to candidate material. */
function blockSourceState(
  block: ReviewScreenState["artifact"]["sections"][number]["blocks"][number],
  claimById: ReadonlyMap<string, ReviewScreenState["artifact"]["claims"][number]>,
): "none" | "sourced" | "unsourced" {
  if (block.claimIds.length === 0) return "none";
  return block.claimIds
    .map((id) => claimById.get(id))
    .every(
      (claim) => claim !== undefined && claim.status !== "disputed" && claim.evidence.length > 0,
    )
    ? "sourced"
    : "unsourced";
}

/** One unresolved finding, tied to the draft line whose wording it judges. */
interface MarginNote {
  readonly finding: ReviewFinding;
  readonly blockId: string;
}

/** Where each margin note sits beside the paper, once the sheet has been measured. */
interface MarginNotePlacement {
  /** Note top, in pixels from the top of the paper, after collision avoidance. */
  readonly tops: ReadonlyMap<string, number>;
  /** The line the note actually judges, so a pushed note keeps a slanted connector. */
  readonly anchors: ReadonlyMap<string, number>;
  /** Notes pushed clear off the foot of the page; they collapse into the "more" affordance. */
  readonly overflow: readonly string[];
  /** Foot of the lowest placed note, so the margin column can be given a real height. */
  readonly contentBottom: number;
}

interface MarginNoteLayout extends MarginNotePlacement {
  readonly columnHeight: number;
}

/** Clear space between two stacked notes. */
const MARGIN_NOTE_GUTTER = 10;
/** Space kept free at the foot of the margin for the "+N more" affordance. */
const MARGIN_MORE_RESERVE = 44;
/** Where the connector meets the note, measured from the note's own top edge. */
const MARGIN_NOTE_ATTACH = 13;

interface MarginNoteBox {
  readonly id: string;
  readonly anchor: number;
  readonly height: number;
}

/**
 * Stacks the notes down the margin. A note sits beside its own line whenever there is room;
 * otherwise it is pushed just clear of the note above, and its connector slants to say so.
 * A note may hang past the foot of the paper, the way marginalia does; a note pushed so far
 * that it no longer starts beside any line is reported as overflow instead.
 */
export function placeMarginNotes(
  boxes: readonly MarginNoteBox[],
  available: number,
): MarginNotePlacement {
  const ordered = [...boxes].sort((left, right) => left.anchor - right.anchor);
  const tops = new Map<string, number>();
  const anchors = new Map<string, number>();
  const overflow: string[] = [];
  let cursor = 0;
  let contentBottom = 0;
  let spilled = false;

  for (const box of ordered) {
    const top = Math.max(box.anchor, cursor);
    if (spilled || top > available) {
      spilled = true;
      overflow.push(box.id);
      continue;
    }
    tops.set(box.id, top);
    anchors.set(box.id, box.anchor);
    contentBottom = Math.max(contentBottom, top + box.height);
    cursor = top + box.height + MARGIN_NOTE_GUTTER;
  }

  return { tops, anchors, overflow, contentBottom };
}

function sameMarginLayout(left: MarginNoteLayout | null, right: MarginNoteLayout): boolean {
  if (left === null) return false;
  if (left.tops.size !== right.tops.size) return false;
  if (left.columnHeight !== right.columnHeight) return false;
  if (left.overflow.length !== right.overflow.length) return false;
  if (left.overflow.some((id, index) => right.overflow[index] !== id)) return false;
  for (const [id, top] of right.tops) {
    if (left.tops.get(id) !== top) return false;
    if (left.anchors.get(id) !== right.anchors.get(id)) return false;
  }
  return true;
}

function claimSourceLabel(claim: ReviewScreenState["artifact"]["claims"][number]): string {
  if (claim.status === "disputed") return "source conflict";
  return claim.evidence.length > 0 ? "source linked" : "not linked to candidate materials";
}

/**
 * What approving does with the candidate's edits (#1901): it makes the next version carrying
 * them, which the critic has not reviewed. Null without edits.
 */
export function approvalEditNote(
  artifact: Pick<ReviewArtifact, "version" | "sections">,
  editedThisSession: ReadonlySet<string>,
  passedOverVersion = 0,
): string | null {
  const edited = new Set(editedThisSession);
  for (const section of artifact.sections)
    for (const block of section.blocks) if (block.edited === true) edited.add(block.id);
  if (edited.size === 0) return null;
  const version = Math.max(artifact.version, passedOverVersion) + 1;
  return plural(edited.size, {
    one: t`Approving makes v${version} with your # edit; the critic has not reviewed it.`,
    other: t`Approving makes v${version} with your # edits; the critic has not reviewed them.`,
  });
}

export function ReviewWorkspace({
  state,
  onAction: dispatchReviewAction,
  onOpenRun,
  onLoadRunForComparison,
  onSaveMarkdownFile,
  exportsDownload = false,
  onChooseRun,
  initialRunComparison = null,
  onBulkFindingDecision,
  onMarkKnownGaps,
  pendingBulkFindingCount = null,
  pendingReviewAction = null,
  onSelectFiles,
  onAddUrl,
  jobRequirements,
  onReadJob,
  onSaveJobCopy,
  onReplaceJob,
  onLoadRunTrace,
  onDownloadFindingsReport,
  onLoadTakenOut,
  onLoadRunRequirementEvidence,
  errorMessage,
  startDisabledReason = null,
  modelSettingsAction,
  startCandidateProfile,
  startModelProfiles,
  applyModelPreset,
  previewStartEvidence,
  workspaceNavigationAction,
  applicationNaming,
  workspaceTitle,
  profilePanel,
  writingPolicyAction,
  onOpenHome,
  onOpenSettings = onOpenHome,
  onOpenProfile,
  onOpenAccomplishments,
  accomplishments,
  providerSignInReadiness,
  setupSummary,
  modelPairChoice,
  documentLanguageChoice,
  startApplicationId = null,
  applicationName,
  pageNavigation,
  headerNotice,
  afterReview,
}: ReviewWorkspaceProps) {
  const workspaceLabel = state.workspaceName ?? state.workspaceId;
  // An earlier run is read-only: its controls are hidden or disabled, every change it would send
  // stops here, and the host refuses one that gets through. So is a run comparison.
  const runComparison = useRunComparison(state, onLoadRunForComparison, initialRunComparison);
  // The comparison takes the desk: the side panel and the open run's banners step aside.
  const comparing = runComparison.active !== null;
  const readOnly = (state.earlierRun !== undefined && state.earlierRun !== null) || comparing;
  // The earlier run the person chose stays read-only but for approval, export and the finding
  // decisions approval needs; revision and new rounds stay on the latest run.
  const chosenRunOpen = !comparing && isChosenEarlierRun(state.earlierRun);
  const approvalOpen = !readOnly || chosenRunOpen;
  const onAction = useCallback(
    (action: ReviewAction): void => {
      const allowed = chosenRunOpen ? chosenRunAllowsAction : earlierRunAllowsAction;
      if (readOnly && !allowed(action.type)) return;
      dispatchReviewAction(action);
    },
    [readOnly, chosenRunOpen, dispatchReviewAction],
  );
  const { latest: latestBrief, refresh: refreshLatestBrief } = useLatestOpportunity(
    jobRequirements?.getLatestOpportunity,
    state.workspaceId,
    `${state.setup.reviewedOpportunity?.briefId ?? ""}:${state.setup.reviewedOpportunity?.version ?? 0}`,
  );
  const requirementsBinding =
    jobRequirements === undefined
      ? undefined
      : withLatestBriefRefresh(jobRequirements, refreshLatestBrief);
  const briefOperations =
    requirementsBinding === undefined ? undefined : briefOperationsOf(requirementsBinding);
  // Replace the job description opens a dialog filled with the current one, so a slip loses
  // nothing; once replaced, the requirements are extracted again from the new job.
  const [replacementDraft, setReplacementDraft] = useState<NewApplicationDraft | null>(null);
  const openJobReplacementDialog =
    onReplaceJob === undefined
      ? undefined
      : () => {
          const show = (job: ApplicationJobResult | null) =>
            setReplacementDraft(replaceJobDraft(job));
          if (onReadJob === undefined) show(null);
          else onReadJob().then(show, () => show(null));
        };
  const extractReplacedJob = () => {
    const create = requirementsBinding?.createOpportunity;
    if (create === undefined) return;
    void runJobRequirementsExtraction(create).then(() => requirementsBinding?.onBriefChanged?.());
  };
  // On the simple path Redakloop reads the job ad and accepts its requirements (#3600).
  const { preference: displayPreference } = useDisplayPreference();
  const extractsBrief = redakloopDecides(displayPreference.mode, "requirements-extract");
  useAutoAcceptBrief(
    latestBrief,
    briefOperations,
    redakloopDecides(displayPreference.mode, "requirements-accept") && !readOnly,
    () => requirementsBinding?.onBriefChanged?.(),
  );
  useNameFromReadJob(
    latestBrief,
    briefOperations,
    applicationNaming,
    redakloopDecides(displayPreference.mode, "application-name") && !readOnly,
    onReadJob,
  );
  // On the simple path Approve also downloads the CV as a Modern PDF (#3603).
  useDownloadAfterApproval(
    state,
    redakloopDecides(displayPreference.mode, "export-format") && approvalOpen,
    onAction,
  );
  const [rawJobChoice, setRawJobChoice] = useState<string | null>(null);
  const [extractionSignal, setExtractionSignal] = useState(0);
  const findingSummary = reviewFindingSummary(state);
  const evidenceMode = runEvidenceModeDisplay(state.evidenceMode);
  const { blocking: blockingFindings, warnings } = findingSummary;
  const acceptedBlockingFindings = blockingFindings.filter(
    (finding) => finding.decision === "accepted",
  );
  const hasArtifact = state.artifact.version > 0;
  // Quick help opens on running a draft until there is one, then on review and export.
  useHelpSection(hasArtifact ? "review" : "draft");
  const approvalReadiness = approvalReadinessForArtifact(state.approvalReadiness, state.artifact);
  const maximumRounds = state.providerTransmissionPreflight.budget.maxRounds;
  const roundLimitRecovery = roundLimitRecoveryRequired(state);
  const roundLimitReached = state.round >= maximumRounds;
  // The same signal that disables Request revision: once the run's rounds, cost or time are used
  // up (#3699), no revision can fix an accepted finding, so Accept stops being a way to resolve a
  // blocking one.
  const noRevision = revisionClosed(state);
  const extraRound = state.extraRound ?? null;
  const decisionContext = useMemo(() => ({ revisionAvailable: !noRevision }), [noRevision]);
  const claimById = useMemo(
    () => new Map(state.artifact.claims.map((claim) => [claim.id, claim])),
    [state.artifact.claims],
  );
  // Which draft lines this reviewer changed in this session. Session-local UI
  // state: it says what a signature would cover, and is not part of the run.
  const [editedBlockIds, setEditedBlockIds] = useState<ReadonlySet<string>>(() => new Set());
  // Edits apply at approval, so the draft locks once it is approved, and while a round runs the
  // next version would replace them (#1925).
  const draftEditable =
    !readOnly && !reviewFinished(state) && !reviewInProgress(state) && !hostRetrying(state);
  const savedBlockText = useMemo(
    () =>
      new Map(
        state.artifact.sections.flatMap((section) =>
          section.blocks.map((block) => [block.id, block.text] as const),
        ),
      ),
    [state.artifact],
  );
  // A line the person added is reworded through its own record, which names the accomplishment
  // it is built from again; any other line is a block edit.
  const addedLines = useMemo(
    () =>
      new Map(
        state.artifact.sections.flatMap((section) =>
          section.blocks.flatMap((block) => {
            const { additionId, afterBlockId, profileId, entryId } = block.added ?? {};
            return additionId === undefined ||
              afterBlockId === undefined ||
              profileId === undefined ||
              entryId === undefined
              ? []
              : [[block.id, { additionId, afterBlockId, profileId, entryId }] as const];
          }),
        ),
      ),
    [state.artifact],
  );
  const addedEntryIds = useMemo(
    () => new Set([...addedLines.values()].map(({ entryId }) => entryId)),
    [addedLines],
  );
  const saveBlockEdit = useCallback(
    (blockId: string, text: string) => {
      const added = addedLines.get(blockId);
      return added === undefined
        ? onAction({ type: "edit-block", blockId, text })
        : onAction({ type: "add-line", ...added, text });
    },
    [onAction, addedLines],
  );
  const draftEdits = useDraftEditBuffer({
    savedText: savedBlockText,
    editable: draftEditable,
    busy: pendingReviewAction !== null,
    save: saveBlockEdit,
  });
  // Settled known gaps are the override for the word-match checks they fail (#1903), and edits
  // change the version the host checks again at approval (#1902), so neither waits for a
  // separate override.
  const knownGapOverride = knownGapReadinessOverride(approvalReadiness, state.findings);
  // A draft that is not ready shows the "left out" findings it sets aside before it approves
  // (#3389). When the final checks fail only on those, the decisions are the override (#3762).
  const setAside = useMemo(
    () => approvalSetAside(approvalReadiness, state.findings, state.artifact),
    [approvalReadiness, state.findings, state.artifact],
  );
  const setAsideOverride = setAsideReadinessOverride(approvalReadiness, setAside);
  const settledOverride = knownGapOverride ?? setAsideOverride;
  const editNote = approvalEditNote(
    state.artifact,
    editedBlockIds,
    state.keptVersion?.passedOverVersion,
  );
  const readinessSettled =
    approvalReadiness?.applicationReady !== false || settledOverride !== null || editNote !== null;
  const canApprove =
    approvalOpen &&
    hasArtifact &&
    state.state === "awaiting-approval" &&
    state.reviewComplete &&
    blockingFindings.length === 0 &&
    readinessSettled &&
    !draftEdits.unsaved;
  // Final CV checks are heuristics, so a person who has reviewed the draft can
  // approve past them with a recorded reason, as with blocking findings.
  const canOverrideReadiness =
    approvalOpen &&
    hasArtifact &&
    state.state === "awaiting-approval" &&
    state.reviewComplete &&
    blockingFindings.length === 0 &&
    approvalReadiness?.applicationReady === false &&
    settledOverride === null &&
    !draftEdits.unsaved;
  const canExport = approvalOpen && canExportReview(state, pendingReviewAction);
  const loadExportPreview = useExportPreview();
  const hasApplicationPanel = useHasApplicationPanel();
  const [exportPreviewOpen, setExportPreviewOpen] = useState(false);
  const exportPending = pendingReviewAction?.action === "export";
  // An action's error shows once: in the footer, beside the buttons that act, or at the top
  // while a provider failure's Retry is there (#1939).
  const approvalExportErrorVisible =
    errorMessage !== undefined &&
    errorMessage !== null &&
    state.state !== "collecting" &&
    state.state !== "provider-error";
  const runInProgress = reviewInProgress(state);
  // A step the host retries on its own reads as a review still going, not one waiting on the person.
  const reviewWorking = runInProgress || hostRetrying(state);
  // Only a reviewed, still unapproved draft gets a verdict; elsewhere the gate explains the state.
  const verdict =
    hasArtifact &&
    state.reviewComplete &&
    !reviewWorking &&
    !roundLimitRecovery &&
    state.approval !== "approved"
      ? sendVerdict({ blocking: blockingFindings, warnings, readiness: approvalReadiness })
      : null;
  const runStatusLine = reviewWorking
    ? inProgressStatus(state)
    : !state.reviewComplete
      ? uncritiquedStatus(state)
      : null;
  const validationLabel = reviewWorking
    ? (runStatusLine?.label ?? "")
    : !hasArtifact
      ? noDraftGuidance(state.state).label
      : knownGapOverride !== null && state.approval !== "approved"
        ? t`Final CV checks fail only on known gaps`
        : setAsideOverride !== null && state.approval !== "approved"
          ? t`Final CV checks fail only on findings you set aside`
          : approvalReadiness?.applicationReady === false && state.approval !== "approved"
            ? editNote !== null
              ? t`Final CV checks run again on your edits`
              : t`Final CV checks block approval`
            : roundLimitRecovery
              ? t`Round limit recovery required`
              : !state.reviewComplete
                ? (runStatusLine?.label ?? "")
                : state.state === "provider-error"
                  ? t`Provider recovery remains before approval`
                  : findingSummary.status === "blocked"
                    ? countedNouns.blockingFinding(blockingFindings.length)
                    : findingSummary.status === "warnings"
                      ? plural(warnings.length, {
                          one: "# unresolved warning",
                          other: "# unresolved warnings",
                        })
                      : t`No unresolved findings`;
  const [jobUrl, setJobUrl] = useState("");
  const [chosenExportFormat, setExportFormat] = useState<ExportFormat | null>(null);
  // The simple path downloads the PDF an application asks for; other hosts keep Markdown first.
  const exportFormat =
    chosenExportFormat ??
    (exportsDownload && redakloopDecides(displayPreference.mode, "export-format")
      ? "pdf"
      : "markdown");
  const [exportTemplate, setExportTemplate] = useExportTemplate(
    exportTemplateApplicationKey(state),
  );
  const [overrideReasons, setOverrideReasons] = useState<Readonly<Record<string, string>>>({});
  const readinessOverrideKey = `${state.runId}:${state.artifact.id}:${state.artifact.version}`;
  const [readinessOverrideDraft, setReadinessOverrideDraft] = useState({
    key: readinessOverrideKey,
    reason: "",
  });
  const readinessOverrideReason =
    readinessOverrideDraft.key === readinessOverrideKey ? readinessOverrideDraft.reason : "";
  // The directions belong to the round they were typed for; a new round starts with none.
  const revisionDirectionKey = `${state.runId}:${state.round}`;
  const [revisionDirectionDraft, setRevisionDirectionDraft] = useState({
    key: revisionDirectionKey,
    text: "",
  });
  const revisionDirection =
    revisionDirectionDraft.key === revisionDirectionKey ? revisionDirectionDraft.text : "";
  // A run whose recorded author prompt predates directions cannot take them.
  const directionsUnavailable = state.runInputs?.authorDirections === false;
  // The footer quotes the directions sent while the round they steer runs.
  const [sentDirection, setSentDirection] = useState<SentRevisionDirection | null>(null);
  const runPanelRef = useRef<HTMLElement>(null);
  const revealRunPanelRequested = useRef(false);
  // Every way to request a revision sends the typed directions, then clears them.
  const requestRevision = useCallback((): void => {
    const direction = directionsUnavailable ? "" : revisionDirection;
    setSentDirection(sentRevisionDirection(state, direction));
    revealRunPanelRequested.current = true;
    sendRevisionRequest(
      direction,
      onAction,
      () => setRevisionDirectionDraft({ key: revisionDirectionKey, text: "" }),
      extraRound !== null,
    );
  }, [extraRound, directionsUnavailable, onAction, revisionDirection, revisionDirectionKey, state]);
  const sidePanel = useSidePanelWidth();
  const { setCollapsed: setSidePanelCollapsed } = sidePanel;
  const showRunPanel = useCallback((): void => {
    if (sidePanel.collapsed) {
      setSidePanelCollapsed(false);
      paletteFocusRequest.current = runPanelRef.current;
      return;
    }
    runPanelRef.current?.scrollIntoView({ block: "nearest" });
  }, [sidePanel.collapsed, setSidePanelCollapsed]);
  // The side panel may be scrolled down to the findings; once the requested round runs, bring
  // Run progress back into view.
  useEffect(() => {
    if (!runInProgress || !revealRunPanelRequested.current) return;
    revealRunPanelRequested.current = false;
    showRunPanel();
  }, [runInProgress, showRunPanel]);
  const endBox = reviewEndBox({
    simplePath: takesSimplePath(displayPreference.mode) && approvalOpen,
    state: state.state,
    hasArtifact,
    reviewComplete: state.reviewComplete,
    working: reviewWorking,
    approved: state.approval === "approved",
    findings: state.findings,
    readiness: approvalReadiness,
    ending: reviewRunEnding(state),
    checkedVersion: state.checkedVersion ?? null,
    revisionClosed: noRevision,
    setAsideSettled: setAsideOverride !== null,
  });
  // The box lists the confirmed gaps as things to prepare for (#3638), so the queue leaves them out.
  const queueFindings = useMemo(
    () =>
      reviewEndBoxListsGaps(endBox)
        ? state.findings.filter((finding) => !isConfirmedCoverageGap(finding))
        : state.findings,
    [endBox, state.findings],
  );
  const calm = takesSimplePath(displayPreference.mode);
  // While a model works on the simple path, its steps take the place of the status banner, and of
  // the empty page and panel until there is a draft (#4038).
  const writing = calm && !readOnly ? writingSteps(state) : null;
  const focusBlocking = calm;
  const stacked = useStackedReview();
  useStackedReviewStartsAtTop(state.workspaceId);
  const takenOut = useTakenOut(
    onLoadTakenOut,
    state.runId,
    state.round,
    redakloopDecides(displayPreference.mode, "unsupported-claims") &&
      (state.state === "awaiting-approval" || state.approval === "approved"),
  );
  const initialQueueState = useMemo(
    () => initialFindingQueueState(queueFindings, focusBlocking),
    [queueFindings, focusBlocking],
  );
  const [findingFilter, setFindingFilter] = useState<FindingQueueFilter>(
    () => initialQueueState.filter,
  );
  const [expandedFindingId, setExpandedFindingId] = useState<string | null>(
    () => initialQueueState.expandedFindingId,
  );
  const [overrideEditingFindingId, setOverrideEditingFindingId] = useState<string | null>(null);
  const findingDecisionRequest = useRef<{
    readonly findingId: string;
    readonly decision: Exclude<FindingDecision, "pending">;
  } | null>(null);
  const findingSummaryButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const findingQueueContext = useRef(`${state.workspaceId}:${state.runId}`);
  const overrideInputRefs = useRef(new Map<string, HTMLInputElement>());
  const [linkedClaimId, setLinkedClaimId] = useState<string | null>(null);
  const draftBlockRefs = useRef(new Map<string, HTMLTextAreaElement>());
  const draftBlockShellRefs = useRef(new Map<string, HTMLDivElement>());
  // The margin: findings drawn beside the line they judge, the way a proof-reader marks a
  // manuscript. Position is measured, never guessed, so a note never drifts off its sentence.
  const sheetRef = useRef<HTMLElement | null>(null);
  const marginColumnRef = useRef<HTMLDivElement | null>(null);
  const docGridRef = useRef<HTMLDivElement | null>(null);
  const marginNoteRefs = useRef(new Map<string, HTMLLIElement>());
  const [marginLayout, setMarginLayout] = useState<MarginNoteLayout | null>(null);
  // Which finding the reviewer is pointing at, wherever they are pointing at it from.
  const [activeFindingId, setActiveFindingId] = useState<string | null>(null);
  const queueFocusRequest = useRef<{
    readonly findingId: string;
    readonly target: "summary" | "override";
  } | null>(null);
  // A draft line is a two-state cell: a marked-up reading view, or the editor. Only one line
  // is open at a time, and which one is session-local UI state, not part of the run.
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [openedBlockId, setOpenedBlockId] = useState<string | null>(null);
  // The finding or draft line whose accomplishments are open under it (#3869); one at a time.
  const [accomplishmentsFor, setAccomplishmentsFor] = useState<string | null>(null);
  const [chosenDraftView, setDraftView] = useState<"changes" | "full" | null>(null);
  const draftView = chosenDraftView ?? "changes";
  const [compareOpen, setCompareOpen] = useState(false);
  // The command palette: every action in this workspace reachable by name, with the reason
  // written on any action that cannot run yet.
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const paletteDialogRef = useRef<HTMLDivElement | null>(null);
  const paletteInputRef = useRef<HTMLInputElement | null>(null);
  // The start a person is confirming: every Start trigger opens the check first, and only its
  // Start button sends the trigger's own action.
  const [pendingStart, setPendingStart] = useState<StartReviewAction | null>(null);
  const startConfirmationRef = useRef<HTMLDivElement | null>(null);
  // Where a palette command wants focus to land. Applied after the palette has returned focus
  // to wherever the reviewer was, so the destination wins.
  const paletteFocusRequest = useRef<HTMLElement | null>(null);
  const traceabilityRef = useRef<HTMLDetailsElement | null>(null);
  const traceabilitySummaryRef = useRef<HTMLElement | null>(null);
  const reviewColumnRef = useRef<HTMLElement | null>(null);
  const findingQueueRef = useRef<HTMLElement | null>(null);
  const hasPreviousArtifact = state.previousArtifact !== null;
  const changesReason = changeMarksUnavailable(hasPreviousArtifact, state.keptVersion);
  const showChanges = changesReason === null && draftView === "changes";
  const draftPaneMode = `${showChanges ? "redline · " : ""}${draftEditable ? "editable" : "read-only"}`;
  const compareVisible = hasPreviousArtifact && compareOpen;
  // One draft on screen needs no column heading of its own: its actions join the toolbar.
  const headingInToolbar = calm && !compareVisible;
  const draftVersionActions =
    state.runId === "pending" || !hasArtifact ? null : (
      <DraftVersionActions
        artifact={state.artifact}
        runId={state.runId}
        current
        {...(draftEditable && draftEdits.unsaved ? { unsavedText: draftEdits.text } : {})}
      />
    );
  const [compareSplit, setCompareSplit] = useCompareSplit();
  const draftWidth = useDraftWidth();
  const { collapsed: collapsedPanels, toggle: togglePanel } = useCollapsedReviewPanels();
  // The footer's Details hold the checklist; a refused approval opens them.
  const [gateDetailsOpen, setGateDetailsOpen] = useDisplayFold();
  // The gate lives in the side panel, so revealing it opens a folded panel too.
  const expandGate = useCallback(() => {
    setGateDetailsOpen(true);
    setSidePanelCollapsed(false);
  }, [setSidePanelCollapsed, setGateDetailsOpen]);
  // A refused approval or export explains itself in the footer, so a folded panel opens to show it.
  useEffect(() => {
    if (approvalExportErrorVisible) setSidePanelCollapsed(false);
  }, [approvalExportErrorVisible, setSidePanelCollapsed]);
  const [readinessOverrideOpen, setReadinessOverrideOpen] = useState(false);
  const { revealGate: revealApprovalGate, attemptApproval } = useApprovalGateFocus({
    state,
    needsGate: approvalAttemptNeedsGate(approvalReadiness, state.approval),
    pending: pendingReviewAction !== null,
    expandGate,
  });
  const approveNow = useCallback((): void => {
    attemptApproval();
    onAction(
      settledOverride === null
        ? { type: "approve" }
        : { type: "approve", readinessOverrideRationale: settledOverride },
    );
  }, [attemptApproval, settledOverride, onAction]);
  // The button and Alt+A both open the set-aside step (#3389), and its own button approves.
  const [setAsideOpenRunId, setSetAsideOpenRunId] = useState<string | null>(null);
  const approveArtifact = useCallback((): void => {
    if (setAside === null) approveNow();
    else setSetAsideOpenRunId(state.runId);
  }, [approveNow, setAside, state.runId]);
  const locateDraftBlock = (blockId: string): void => {
    draftBlockShellRefs.current
      .get(blockId)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
    // Opening the line moves the caret into it.
    setEditingBlockId(blockId);
    draftBlockRefs.current.get(blockId)?.focus();
  };
  // An accomplishment's wording replaces a line's text as the person's own edit (#3871): shown in
  // the line, saved like typing, and theirs to adjust.
  const applyAccomplishmentWording = (blockId: string, text: string): void => {
    setEditedBlockIds((current) =>
      current.has(blockId) ? current : new Set(current).add(blockId),
    );
    draftEdits.change(blockId, text);
    locateDraftBlock(blockId);
  };
  // A left-out accomplishment becomes a line of the draft under its role (#3877): recorded as the
  // person's own, with the entry's sources as its evidence, and shown where it lands.
  const [revealAddedLine, setRevealAddedLine] = useState<string | null>(null);
  const addAccomplishmentLine = (
    entry: LedgerEntryView,
    roleTitle: string,
    afterBlockId?: string,
  ): void => {
    const profileId = accomplishments?.profileId;
    const anchor =
      afterBlockId === undefined
        ? addedLineAnchor(state.artifact.sections, roleTitle, entry.action.value)
        : { afterBlockId };
    if (profileId === undefined || anchor === null) return;
    const additionId = additionIdForEntry(entry.id);
    onAction({
      type: "add-line",
      additionId,
      profileId,
      entryId: entry.id,
      afterBlockId: anchor.afterBlockId,
      text: plainLedgerText(entry.action.value),
    });
    setRevealAddedLine(`candidate-added-${additionId}`);
  };
  useEffect(() => {
    // The line's shell exists once the host's state holds the added line.
    if (revealAddedLine === null || !addedLines.has(revealAddedLine)) return;
    draftBlockShellRefs.current
      .get(revealAddedLine)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
    setRevealAddedLine(null);
  }, [revealAddedLine, addedLines]);
  const draftSections = useMemo(
    () => pairDraftSections(state.artifact, state.previousArtifact),
    [state.artifact, state.previousArtifact],
  );
  // A finding earns a place in the margin only when it names a claim that resolves to a line
  // on the page. Everything else stays in the queue, which remains the complete list.
  const marginNotes = useMemo<readonly MarginNote[]>(() => {
    const notes: MarginNote[] = [];
    for (const finding of state.findings) {
      if (!isUnresolvedFinding(finding) || finding.claimId === undefined) continue;
      const blockId = claimBlockId(state.artifact, finding.claimId);
      if (blockId === null) continue;
      notes.push({ finding, blockId });
    }
    return notes;
  }, [state.artifact, state.findings]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [confirmedPolicyFingerprint, setConfirmedPolicyFingerprint] = useState<string | null>(null);
  const queueCounts = findingQueueCounts(queueFindings);
  // Whether a critique has judged the current draft; before it, there is nothing to resolve.
  const critiqued = hasArtifact && state.reviewComplete;
  const { selected: chosenWorkTab, select: selectWorkTab } = useReviewWorkTab(
    defaultReviewWorkTab(queueCounts.needsAction),
  );
  const workTabs = [
    findingsTabLabel(queueCounts.needsAction),
    ...(state.coverage === undefined || state.coverage === null
      ? []
      : [coverageTabLabel(state.coverage)]),
    ...(onReadJob === undefined ? [] : [jobTabLabel()]),
  ];
  const workTab = availableReviewWorkTab(chosenWorkTab, workTabs);
  const tabbedWork = workTabs.length > 1;
  // Under another tab the queue shows no current finding, as a folded queue did before.
  const findingsCollapsed = tabbedWork && workTab !== "findings";
  const expandFindings = useCallback(() => selectWorkTab("findings"), [selectWorkTab]);
  // "Read the job" unfolds a folded side panel, opens its Job tab and brings the tab into view,
  // so the button never looks dead while the job sits in a hidden panel.
  const showJob = (): void => {
    const tab = document.getElementById(reviewWorkTabDomId("job"));
    if (sidePanel.collapsed || workTab !== "job") {
      if (sidePanel.collapsed) setSidePanelCollapsed(false);
      paletteFocusRequest.current = tab;
      selectWorkTab("job");
      return;
    }
    tab?.scrollIntoView({ block: "start" });
    tab?.focus();
  };
  const [coverageCardsShown, setCoverageCardsShown] = useState(false);
  const filteredFindings = filterFindingQueue(queueFindings, findingFilter);
  const findingDecisionPending = pendingReviewAction?.action === "finding-decision";
  // An approved run shows its finding decisions as they were recorded; the host refuses new ones.
  // An approved run shows its decisions as recorded, and a run that stopped before approval takes
  // none (the host refuses them, #3639), so neither offers the decision buttons.
  const findingDecisionsOpen =
    approvalOpen &&
    state.state !== "approved" &&
    state.state !== "exported" &&
    state.state !== "stopped" &&
    state.state !== "budget-exhausted";
  const findingDecisionsLocked = !findingDecisionsOpen || findingDecisionPending;
  const bulkDecisionAvailable =
    findingDecisionsOpen &&
    onBulkFindingDecision !== undefined &&
    findingFilter !== "resolved" &&
    filteredFindings.some(isUnresolvedFinding);
  const bulkWordMatchNote = bulkWordMatchWarning(filteredFindings.filter(isUnresolvedFinding));
  const bulkBlockingNote = bulkBlockingSkipNote(
    filteredFindings.filter(isUnresolvedFinding),
    decisionContext,
  );
  const knownGapIds =
    findingDecisionsOpen && onMarkKnownGaps !== undefined && !reviewEndBoxListsGaps(endBox)
      ? pendingConfirmedGapIds(state.findings)
      : [];
  const knownGapsLabel = markKnownGapsLabel(knownGapIds.length);
  // On the simple path one "What now" box ends the review (#3637): confirmed gaps never block,
  // so its Approve settles them as known gaps, then approves once those decisions are saved.
  const approveAfterGaps = useRef(false);
  useEffect(() => {
    if (!approveAfterGaps.current || pendingReviewAction !== null) return;
    approveAfterGaps.current = false;
    if (pendingConfirmedGapIds(state.findings).length === 0 && canApprove) approveArtifact();
  }, [pendingReviewAction, state.findings, canApprove, approveArtifact]);
  const endBoxPendingGaps = endBox?.kind === "ready" ? endBox.pendingGapIds : [];
  const runEndBoxAction = (): void => {
    if (endBox === null) return;
    if (endBox.kind === "points" && endBox.waitsForRevision) {
      if (revisionReason === null) requestRevision();
      return;
    }
    if (endBox.kind === "points") {
      // Go to the point itself: stacked, the queue is a long way under the draft.
      const blocking = queueFindings.filter(
        (finding) => finding.severity === "error" && isUnresolvedFinding(finding),
      );
      const first = blocking.find(({ decision }) => decision !== "accepted") ?? blocking[0];
      setSidePanelCollapsed(false);
      if (first !== undefined) revealFindingInQueue(first.id);
      setFindingFilter("blocking");
      return;
    }
    if (endBox.kind === "checks") {
      expandGate();
      setReadinessOverrideOpen(true);
      return;
    }
    if (endBox.kind === "ended") {
      if (endBox.main === "open-for-approval") onAction({ type: "resume" });
      // The host brings back the run's last checked version (#3686).
      if (endBox.main === "return-to-checked") onAction({ type: "recover-to-review" });
      return;
    }
    if (endBoxPendingGaps.length > 0 && onMarkKnownGaps !== undefined) {
      approveAfterGaps.current = true;
      onMarkKnownGaps(endBoxPendingGaps);
      return;
    }
    approveArtifact();
  };
  // The footer agrees with the box: a draft blocked only by confirmed gaps reads as ready.
  // Only where the gate would contradict it: confirmed gaps it settles, or a run that ended.
  const endBoxBlocker =
    endBox?.kind === "ready" && reviewEndBoxListsGaps(endBox)
      ? {
          kind: "ready" as const,
          text: reviewEndBoxText(endBox, false).title,
          tone: "safe" as const,
        }
      : endBox?.kind === "ended"
        ? {
            kind: "waiting" as const,
            text: reviewEndBoxText(endBox, false).title,
            tone: "neutral" as const,
          }
        : // The box names the failing checks in plain words; their codes stay under Details (#3650).
          endBox?.kind === "checks"
          ? {
              kind: "final-checks" as const,
              text: reviewEndBoxText(endBox, false).title,
              tone: "warning" as const,
            }
          : null;
  const previousNeedsActionCount = useRef(queueCounts.needsAction);
  const policyConfirmed =
    confirmedPolicyFingerprint === state.providerTransmissionPreflight.fingerprint;
  const transmissionReady =
    !state.providerTransmissionPreflight.required ||
    state.providerTransmissionPreflight.acknowledged;
  const retryRemainingMs = retryWaitMs(state.providerFailure?.retryNotBefore ?? null, nowMs);
  const resumeRun = useCallback(() => onAction({ type: "resume" }), [onAction]);
  useResumeWhenFree(
    {
      runId: state.runId,
      round: state.round,
      executionStatus: state.execution.status,
      retryReady:
        state.providerFailure?.availableActions.includes("retry") === true && retryRemainingMs <= 0,
      step: state.providerFailure?.step ?? null,
    },
    // Restarting is shared (#3596): free resumes happen on their own, anything paid still asks.
    takesSimplePath(displayPreference.mode) &&
      !readOnly &&
      transmissionReady &&
      pendingReviewAction === null,
    resumeRun,
  );
  const gateConditions: readonly { id: string; label: string; met: boolean }[] = [
    { id: "draft", label: t`Draft artifact produced`, met: hasArtifact },
    // `reviewComplete` measures that a critique finished, not that it was
    // independent. Calling it "independent" here would restate the over-claim
    // the trust strip was corrected to avoid: an overridden shared-lineage run
    // completes a critique that was, by its own record, not independent.
    { id: "critique", label: t`Critique completed`, met: state.reviewComplete },
    {
      id: "independence",
      label: independenceGateLabel(state.providerExposure.independentReview),
      met: state.providerExposure.independentReview?.lineagesDistinct === true,
    },
    {
      id: "blocking",
      label: t`Blocking findings resolved or overridden`,
      met: hasArtifact && blockingFindings.length === 0,
    },
    ...(approvalReadiness !== null &&
    (state.approval !== "approved" || approvalReadiness.overridden === true)
      ? [
          {
            id: "application-readiness",
            label:
              approvalReadiness.overridden === true
                ? t`Final CV checks overridden with a recorded reason`
                : t`Final CV checks passed`,
            met: approvalReadiness.applicationReady || approvalReadiness.overridden === true,
          },
        ]
      : []),
    ...(state.providerTransmissionPreflight.required
      ? [
          {
            id: "transmission",
            label: t`Provider transmission acknowledged`,
            met: state.providerTransmissionPreflight.acknowledged,
          },
        ]
      : []),
  ];
  const costLabel = runCostLabel(state);
  const budgetRatio =
    state.budgetUsd === null || state.budgetUsd <= 0
      ? null
      : Math.min(1, state.totalCostUsd / state.budgetUsd);

  useEffect(() => {
    const nextContext = `${state.workspaceId}:${state.runId}`;
    if (findingQueueContext.current === nextContext) return;

    findingQueueContext.current = nextContext;
    previousNeedsActionCount.current = queueCounts.needsAction;
    const nextQueueState = initialFindingQueueState(queueFindings, focusBlocking);
    setFindingFilter(nextQueueState.filter);
    setExpandedFindingId(nextQueueState.expandedFindingId);
    setOverrideEditingFindingId(null);
    setEditedBlockIds(new Set());
    setEditingBlockId(null);
    findingDecisionRequest.current = null;
  }, [focusBlocking, queueCounts.needsAction, queueFindings, state.runId, state.workspaceId]);

  useEffect(() => {
    const previousCount = previousNeedsActionCount.current;
    previousNeedsActionCount.current = queueCounts.needsAction;
    if (previousCount !== 0 || queueCounts.needsAction === 0) return;

    const arrived = initialFindingQueueState(queueFindings, focusBlocking);
    setFindingFilter(arrived.filter);
    setExpandedFindingId(arrived.expandedFindingId);
    setOverrideEditingFindingId(null);
  }, [focusBlocking, queueCounts.needsAction, queueFindings]);

  useEffect(() => {
    if (!findingDecisionPending && findingDecisionRequest.current !== null) {
      const request = findingDecisionRequest.current;
      const updatedFinding = state.findings.find((finding) => finding.id === request.findingId);
      findingDecisionRequest.current = null;
      if (updatedFinding?.decision !== request.decision) return;

      const visibleFindings = filterFindingQueue(queueFindings, findingFilter);
      const nextFindingId = nextActionableFindingId(visibleFindings, request.findingId);
      setExpandedFindingId(nextFindingId);
      setOverrideEditingFindingId(null);
      if (nextFindingId !== null) {
        findingSummaryButtonRefs.current.get(nextFindingId)?.focus();
      }
    }
  }, [findingDecisionPending, findingFilter, queueFindings, state.findings]);

  useEffect(() => {
    if (findingFilter === "needs-action" && queueCounts.needsAction === 0) {
      setFindingFilter("resolved");
      setExpandedFindingId(null);
    }
  }, [findingFilter, queueCounts.needsAction]);

  useEffect(() => {
    setNowMs(Date.now());
    if (state.providerFailure?.retryNotBefore === null || state.providerFailure === null) {
      return undefined;
    }
    const retryAt = Date.parse(state.providerFailure.retryNotBefore);
    if (!Number.isFinite(retryAt) || retryAt <= Date.now()) return undefined;
    const timer = window.setInterval(() => {
      const currentTime = Date.now();
      setNowMs(currentTime);
      if (currentTime >= retryAt) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [state.providerFailure?.retryNotBefore, state.providerFailure]);

  // A draft line takes exactly the height of its own text, so the sheet shows
  // no blank filler under a short summary.
  const draftBlockText = state.artifact.sections
    .flatMap((section) => section.blocks.map((block) => block.text))
    .join("\u001f");

  useSheetLayoutEffect(() => {
    for (const textarea of draftBlockRefs.current.values()) {
      // A hidden editor has no layout to measure; it is sized when its line opens.
      if (textarea.hidden) continue;
      textarea.style.height = "auto";
      // These boxes are border-box, and scrollHeight excludes the border.
      const frame = textarea.offsetHeight - textarea.clientHeight;
      textarea.style.height = `${textarea.scrollHeight + frame}px`;
    }
  }, [draftBlockText, editingBlockId]);

  // Opening a line moves the caret into it, however the line was opened.
  useEffect(() => {
    if (editingBlockId === null) return;
    draftBlockRefs.current.get(editingBlockId)?.focus();
  }, [editingBlockId]);

  // The margin is measured, not laid out by the flow: a note has to line up with a sentence
  // inside the paper, and only the browser knows where that sentence ended up.
  useSheetLayoutEffect(() => {
    const sheet = sheetRef.current;
    const column = marginColumnRef.current;
    if (sheet === null || column === null || marginNotes.length === 0) {
      setMarginLayout(null);
      return undefined;
    }

    const measure = (): void => {
      // Below the narrow breakpoint the margin is removed altogether and the queue is the
      // only view of findings, so there is nothing to place.
      if (column.offsetParent === null) {
        setMarginLayout(null);
        return;
      }
      const sheetTop = sheet.getBoundingClientRect().top;
      const boxes: MarginNoteBox[] = [];
      for (const note of marginNotes) {
        const shell = draftBlockShellRefs.current.get(note.blockId);
        const element = marginNoteRefs.current.get(note.finding.id);
        if (shell === undefined || element === undefined) continue;
        boxes.push({
          id: note.finding.id,
          anchor: shell.getBoundingClientRect().top - sheetTop,
          height: element.offsetHeight,
        });
      }

      const height = sheet.offsetHeight;
      const placement = placeMarginNotes(boxes, height);
      // The margin grows to hold its notes, so a short page still shows them beside the
      // sentence; only once something has spilled is room kept for the "more" affordance.
      const next: MarginNoteLayout = {
        ...placement,
        columnHeight: Math.max(
          height,
          placement.contentBottom + (placement.overflow.length > 0 ? MARGIN_MORE_RESERVE : 0),
        ),
      };
      setMarginLayout((current) => (sameMarginLayout(current, next) ? current : next));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(sheet);
    observer.observe(column);
    return () => observer.disconnect();
  }, [compareVisible, draftBlockText, editingBlockId, editedBlockIds, marginNotes, showChanges]);

  // Reaching the queue from the margin: the row is expanded first, then focused, because the
  // control being focused may only have been rendered by that expansion.
  useEffect(() => {
    const request = queueFocusRequest.current;
    if (request === null) return;
    const element =
      request.target === "override"
        ? overrideInputRefs.current.get(request.findingId)
        : findingSummaryButtonRefs.current.get(request.findingId);
    if (element === undefined) return;
    queueFocusRequest.current = null;
    // Stacked, the point's decisions are under it, so it goes to the top of the window.
    element.scrollIntoView({ block: stacked ? "start" : "nearest" });
    element.focus();
  });

  const closePalette = useCallback(() => setPaletteOpen(false), []);
  useModalFocusTrap(paletteOpen, paletteDialogRef, closePalette);
  const closeStartConfirmation = useCallback(() => setPendingStart(null), []);
  useModalFocusTrap(pendingStart !== null, startConfirmationRef, closeStartConfirmation);
  const startEvidence = useStartEvidencePreview(pendingStart !== null, previewStartEvidence);
  const requestStart = useCallback(
    (action: StartReviewAction): void => {
      if (readOnly && !earlierRunAllowsAction(action.type)) return;
      setPendingStart(action);
    },
    [readOnly],
  );
  const [runDetailsOpen, setRunDetailsOpen] = useState(false);
  const runDetailsButtonRef = useRef<HTMLButtonElement>(null);
  const runDetailsId = `${useId()}-run-details`;
  const sidePanelId = `${useId()}-side-panel`;
  const openRunDetails = useCallback(() => setRunDetailsOpen(true), []);
  const closeRunDetails = useCallback(() => setRunDetailsOpen(false), []);

  const submitUrl = (target: "job-description"): void => {
    const value = jobUrl.trim();
    if (value === "" || onAddUrl === undefined) return;
    onAddUrl(target, value);
    setJobUrl("");
  };

  // The margin and the queue are two views of one set of objects, so every route into a
  // finding runs through the same three calls and lands the reviewer in the same place.
  const revealFindingInQueue = useCallback(
    (findingId: string, target: "summary" | "override" = "summary"): void => {
      const visible = filterFindingQueue(queueFindings, findingFilter).some(
        (finding) => finding.id === findingId,
      );
      if (!visible) setFindingFilter("needs-action");
      expandFindings();
      setExpandedFindingId(findingId);
      setActiveFindingId(findingId);
      queueFocusRequest.current = { findingId, target };
    },
    [expandFindings, findingFilter, queueFindings],
  );

  // One decision path for both views: the same action, the same "advance to the next
  // actionable finding" bookkeeping, whichever control the reviewer reached for.
  const decideFinding = useCallback(
    (findingId: string, decision: Exclude<FindingDecision, "pending" | "overridden">): void => {
      // A decision already recorded is not sent again (its button says so).
      if (state.findings.find(({ id }) => id === findingId)?.decision === decision) return;
      findingDecisionRequest.current = { findingId, decision };
      onAction({ type: "finding-decision", findingId, decision });
    },
    [onAction, state.findings],
  );

  const beginOverride = useCallback((finding: ReviewFinding): void => {
    setOverrideReasons((current) =>
      current[finding.id] === undefined
        ? { ...current, [finding.id]: finding.rationale ?? "" }
        : current,
    );
    setOverrideEditingFindingId(finding.id);
  }, []);

  // The palette belongs to a run: before one exists there is no draft, no queue and no
  // traceability, and a list of commands that cannot run is not a command list.
  const paletteAvailable = state.state !== "collecting";

  const openPalette = useCallback((): void => {
    setPaletteQuery("");
    setPaletteOpen(true);
  }, []);

  // The rail's Findings button: in a folded side panel or under the Coverage tab the queue
  // appears on the next render, where the palette's focus effect lands; otherwise it is already
  // on screen.
  const checksBlocker = footerBlocker(state, approvalReadiness, verdict, editNote !== null);
  // Findings the person set aside are the only failing checks, so the footer says approve (#3762).
  const gateBlocker =
    setAsideOverride !== null &&
    (checksBlocker.kind === "final-checks" || checksBlocker.kind === "edited-checks")
      ? {
          kind: "ready" as const,
          text: SET_ASIDE_SETTLED_BLOCKER(setAside?.draftEdited === true),
          tone: "safe" as const,
        }
      : checksBlocker;
  const openFindings = (): void => {
    const queue = findingQueueRef.current;
    if (sidePanel.collapsed) setSidePanelCollapsed(false);
    if (findingsCollapsed || sidePanel.collapsed) {
      paletteFocusRequest.current = queue;
      expandFindings();
      return;
    }
    queue?.scrollIntoView({ block: "start" });
    queue?.focus();
  };
  const openTraceability = (): void => {
    const details = traceabilityRef.current;
    if (details === null) return;
    details.open = true;
    const summary = traceabilitySummaryRef.current;
    // The bar is docked at the column's foot, so this only scrolls in the narrow layout.
    summary?.scrollIntoView({ block: "nearest" });
    summary?.focus();
  };

  // Triage from the keyboard. The bare letters act on the finding the queue is on; the
  // artifact gate keeps its Alt chords, so approving is never one keystroke away.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // A key a modal already answered (Escape closing it) must not also act on the page, or it
      // would pull focus away from the control the modal hands it back to.
      if (paletteOpen || pendingStart !== null || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;

      // Escape leaves the override editor even from inside its own input: that is the one
      // place a reviewer is typing and still expects a key to answer.
      if (event.key === "Escape" && overrideEditingFindingId !== null) {
        event.preventDefault();
        const editingFindingId = overrideEditingFindingId;
        setOverrideEditingFindingId(null);
        findingSummaryButtonRefs.current.get(editingFindingId)?.focus();
        return;
      }

      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable === true ||
        editingBlockId !== null;
      if (typing) return;

      if ((event.ctrlKey || event.metaKey) && (event.key === "k" || event.key === "K")) {
        if (!paletteAvailable) return;
        event.preventDefault();
        openPalette();
        return;
      }

      // Cmd chords belong to the browser (select all, reload, print), and Alt chords are read by
      // physical key, since Option+A types "å" on a Mac.
      if (event.metaKey) return;
      if (event.altKey) {
        const chord = reviewChord(event);
        if (chord === "approve") {
          if (canApprove) {
            event.preventDefault();
            approveArtifact();
          } else if (approvalAttemptNeedsGate(approvalReadiness, state.approval)) {
            event.preventDefault();
            revealApprovalGate();
          }
        } else if (chord === "revision") {
          if (
            state.state === "awaiting-approval" &&
            state.reviewComplete &&
            !noRevision &&
            // A round that costs credits is asked for with the button that names its price.
            extraRound === null &&
            transmissionReady
          ) {
            event.preventDefault();
            requestRevision();
          }
        } else if (chord === "export") {
          if (canExport) {
            event.preventDefault();
            onAction(exportReviewAction(exportFormat, exportTemplate));
          }
        } else if (chord === "preview") {
          if (canExport && loadExportPreview !== undefined) {
            event.preventDefault();
            setExportPreviewOpen(true);
          }
        }
        return;
      }

      // A half-typed rationale owns the queue until it is saved or abandoned.
      if (event.ctrlKey || event.shiftKey || overrideEditingFindingId !== null) return;

      const queue = filterFindingQueue(queueFindings, findingFilter);
      if (queue.length === 0) return;
      // A folded queue shows no current finding, so no letter may decide one. Moving through
      // the queue unfolds it instead; the next move lands on a finding the reviewer can see.
      if (findingsCollapsed) {
        const moves = ["j", "J", "k", "K", "ArrowDown", "ArrowUp"];
        if (moves.includes(event.key)) {
          event.preventDefault();
          expandFindings();
        }
        return;
      }
      const active = document.activeElement;
      const focusedId =
        queue.find((finding) => findingSummaryButtonRefs.current.get(finding.id) === active)?.id ??
        null;
      // Selection follows the expanded row, and falls back to the summary button that holds
      // focus, so a row collapsed with Enter can still be decided where it stands.
      const currentId =
        expandedFindingId !== null && queue.some((finding) => finding.id === expandedFindingId)
          ? expandedFindingId
          : focusedId;
      const currentIndex =
        currentId === null ? -1 : queue.findIndex((finding) => finding.id === currentId);

      const step = (delta: number): void => {
        const nextIndex =
          currentIndex === -1
            ? delta > 0
              ? 0
              : queue.length - 1
            : Math.min(queue.length - 1, Math.max(0, currentIndex + delta));
        const next = queue[nextIndex];
        if (next === undefined) return;
        setExpandedFindingId(next.id);
        setActiveFindingId(next.id);
        setLinkedClaimId(next.claimId ?? null);
        const button = findingSummaryButtonRefs.current.get(next.id);
        button?.scrollIntoView({ block: "nearest" });
        button?.focus();
      };

      if (event.key === "j" || event.key === "J" || event.key === "ArrowDown") {
        event.preventDefault();
        step(1);
        return;
      }
      if (event.key === "k" || event.key === "K" || event.key === "ArrowUp") {
        event.preventDefault();
        step(-1);
        return;
      }
      if (event.key === "Enter") {
        // A focused control already answers Enter itself; only the page-level case is ours.
        const nativeTarget =
          target?.tagName === "BUTTON" || target?.tagName === "A" || target?.tagName === "SUMMARY";
        if (nativeTarget || currentId === null) return;
        event.preventDefault();
        setExpandedFindingId((current) => (current === currentId ? null : currentId));
        findingSummaryButtonRefs.current.get(currentId)?.focus();
        return;
      }
      if (event.key === "Escape") {
        if (expandedFindingId === null) return;
        event.preventDefault();
        const collapsedId = expandedFindingId;
        setExpandedFindingId(null);
        findingSummaryButtonRefs.current.get(collapsedId)?.focus();
        return;
      }

      const finding = currentIndex === -1 ? undefined : queue[currentIndex];
      if (finding === undefined || findingDecisionsLocked) return;

      if (event.key === "o" || event.key === "O") {
        event.preventDefault();
        beginOverride(finding);
        revealFindingInQueue(finding.id, "override");
        return;
      }
      const decision = findingDecisionKeys[event.key.toLowerCase()];
      if (decision === undefined) return;
      if (decision === "accepted" && acceptUnavailable(finding, decisionContext)) return;
      event.preventDefault();
      decideFinding(finding.id, decision);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    beginOverride,
    approvalReadiness,
    approveArtifact,
    canApprove,
    canExport,
    exportFormat,
    exportTemplate,
    loadExportPreview,
    decideFinding,
    decisionContext,
    editingBlockId,
    expandFindings,
    expandedFindingId,
    findingDecisionsLocked,
    findingFilter,
    findingsCollapsed,
    onAction,
    openPalette,
    overrideEditingFindingId,
    paletteAvailable,
    paletteOpen,
    pendingStart,
    requestRevision,
    revealApprovalGate,
    revealFindingInQueue,
    queueFindings,
    state.approval,
    state.reviewComplete,
    noRevision,
    extraRound,
    state.state,
    transmissionReady,
  ]);

  // A palette command that moves focus lands after the dialog has handed focus back to
  // wherever the reviewer was, so the destination wins over the restore.
  useEffect(() => {
    const target = paletteFocusRequest.current;
    if (target === null) return;
    paletteFocusRequest.current = null;
    target.scrollIntoView({ block: "start" });
    target.focus();
  });

  const renderAutopilotToggle = () =>
    state.setup.autopilot === undefined ? null : (
      <AutopilotToggle
        enabled={state.setup.autopilot}
        maximumRounds={maximumRounds}
        disabled={pendingReviewAction !== null}
        onChange={(enabled) => onAction({ type: "set-autopilot", enabled })}
      />
    );
  const resumeButton = (
    <button
      className="button button-primary"
      type="button"
      disabled={!transmissionReady}
      onClick={() => onAction({ type: "resume" })}
    >
      <PlayIcon />
      {t`Resume review`}
    </button>
  );
  const pendingActionReason =
    readOnly && !chosenRunOpen
      ? earlierRunRefusal()
      : pendingReviewAction === null
        ? null
        : t`Another review action is already running.`;
  // On the chosen earlier run, approval and export are open but every other change is not.
  const runChangeReason = chosenRunOpen ? chosenRunRefusal() : pendingActionReason;
  const revisionReason = !hasArtifact
    ? t`No draft artifact available yet.`
    : roundLimitRecovery
      ? t`Return to the last fully reviewed round before requesting another revision.`
      : !state.reviewComplete
        ? t`Independent critique has not completed.`
        : roundLimitReached
          ? t`Maximum of ${maximumRounds} rounds reached. Create a workspace with a higher limit to continue.`
          : noRevision
            ? (revisionUnavailableReason(state, maximumRounds) ?? runChangeReason)
            : state.state !== "awaiting-approval"
              ? t`The run is ${stateLabel(state.state)}, not awaiting approval.`
              : !transmissionReady
                ? t`Provider transmission has not been acknowledged.`
                : runChangeReason;
  const endBoxDisabled =
    endBox === null
      ? true
      : endBox.kind === "ready"
        ? draftEdits.unsaved ||
          (endBoxPendingGaps.length > 0
            ? !findingDecisionsOpen || onMarkKnownGaps === undefined
            : !canApprove)
        : endBox.kind === "checks"
          ? !canOverrideReadiness
          : endBox.kind === "points" && endBox.waitsForRevision
            ? revisionReason !== null
            : false;
  // A revision that cannot happen in this run at all folds the directions field away, so a
  // greyed-out field never looks usable; a briefly blocked one keeps the field and its text.
  const lastingRevisionBlock = revisionUnavailableReason(state, maximumRounds);
  const comparisonReason = hasPreviousArtifact
    ? null
    : t`There is no previous version to compare with.`;
  const paletteCommands: readonly PaletteCommand[] = [
    {
      id: "approve",
      label: t`Approve artifact`,
      note: "Alt+A",
      disabledReason: !hasArtifact
        ? t`No draft artifact available yet.`
        : !state.reviewComplete
          ? t`Independent critique has not completed.`
          : blockingFindings.length > 0
            ? plural(blockingFindings.length, {
                one: "# blocking finding still needs a decision.",
                other: "# blocking findings still need a decision.",
              })
            : state.state !== "awaiting-approval"
              ? t`The run is ${stateLabel(state.state)}, not awaiting approval.`
              : pendingActionReason,
      run: approveArtifact,
    },
    {
      id: "recover-round-limit",
      label: t`Return to reviewed Round ${Math.max(1, state.round - 1)}`,
      note: t`Undo an empty round opened after the configured limit`,
      disabledReason: roundLimitRecovery ? runChangeReason : t`Round-limit recovery is not needed.`,
      run: () => onAction({ type: "recover-round-limit" }),
    },
    {
      id: "request-revision",
      label: extraRound === null ? t`Request revision` : extraRoundLabel(extraRound),
      note: extraRound === null ? "Alt+R" : "",
      disabledReason: revisionReason,
      run: requestRevision,
    },
    {
      id: "export",
      label: `Export ${exportFormatLabels[exportFormat]}…`,
      note: "Alt+E",
      disabledReason: canExport
        ? null
        : !state.reviewComplete
          ? t`Independent critique has not completed.`
          : state.state !== "approved" && state.state !== "exported"
            ? t`The artifact has not been approved.`
            : (pendingActionReason ?? t`Export is unavailable right now.`),
      run: () => onAction(exportReviewAction(exportFormat, exportTemplate)),
    },
    {
      id: "resume",
      label: t`Resume`,
      note: t`Continue this run from its durable step`,
      disabledReason:
        state.execution.status !== "interrupted" && state.state !== "paused"
          ? t`This run is neither paused nor interrupted.`
          : !transmissionReady
            ? t`Provider transmission has not been acknowledged.`
            : runChangeReason,
      run: () => onAction({ type: "resume" }),
    },
    {
      id: "stop",
      label: t`Stop`,
      note: t`End this run without losing its history`,
      disabledReason:
        state.execution.status !== "running" && state.execution.status !== "interrupted"
          ? t`Nothing is running to stop.`
          : runChangeReason,
      run: () => onAction({ type: "stop" }),
    },
    {
      id: "start",
      label: t`Start a new review`,
      note: t`Run the author–critic loop again`,
      disabledReason: !canStartNewReview(state)
        ? t`A review is already under way.`
        : !transmissionReady
          ? t`Provider transmission has not been acknowledged.`
          : startDisabledReason
            ? startDisabledReason
            : pendingActionReason,
      run: () => requestStart({ type: "start" }),
    },
    {
      id: "draft-view",
      label: showChanges ? t`Read the full draft` : t`Read changes only`,
      note: showChanges
        ? t`Drop the change marks and read the draft as it stands`
        : t`Mark every word that changed since the previous version`,
      disabledReason: changesReason,
      run: () => setDraftView(showChanges ? "full" : "changes"),
    },
    {
      id: "compare",
      label:
        state.previousArtifact === null
          ? t`Compare with the previous version`
          : t`Compare with v${state.previousArtifact.version}`,
      note: compareVisible
        ? t`Close the previous version beside the draft`
        : t`Open the previous version beside the draft`,
      disabledReason: comparisonReason,
      run: () => setCompareOpen((current) => !current),
    },
    {
      id: "sources",
      label: t`Open claim traceability`,
      note: t`Show where each claim's wording came from`,
      disabledReason: null,
      run: () => openTraceability(),
    },
    {
      id: "keys",
      label: t`Open provider authentication`,
      note: t`Provider sign-in is under Settings`,
      disabledReason:
        onOpenSettings === undefined
          ? t`This host has no Settings to open provider sign-in from.`
          : null,
      run: () => onOpenSettings?.(),
    },
    {
      id: "go-draft",
      label: t`Go to the draft`,
      note: t`Move to the document under review`,
      disabledReason: null,
      run: () => {
        paletteFocusRequest.current = reviewColumnRef.current;
      },
    },
    {
      id: "go-findings",
      label: t`Go to the findings queue`,
      note: t`Move to critique triage`,
      disabledReason: null,
      run: () => {
        expandFindings();
        const first = filteredFindings[0];
        const summary =
          first === undefined ? undefined : findingSummaryButtonRefs.current.get(first.id);
        paletteFocusRequest.current = summary ?? findingQueueRef.current;
      },
    },
  ];
  const paletteMatches = matchPaletteCommands(paletteCommands, paletteQuery);

  const runPaletteCommand = (command: PaletteCommand): void => {
    if (command.disabledReason !== null) return;
    command.run();
    setPaletteOpen(false);
  };

  const focusPaletteCommand = (index: number): void => {
    const elements = Array.from(
      paletteDialogRef.current?.querySelectorAll<HTMLButtonElement>(".palette-command") ?? [],
    );
    if (elements.length === 0) return;
    elements[Math.min(elements.length - 1, Math.max(0, index))]?.focus();
  };

  // One critique finding, written beside the sentence it judges. The four decision controls
  // dispatch exactly what the queue dispatches; Override hands off to the queue, which is
  // where the required rationale is typed.
  const renderMarginNote = (note: MarginNote) => {
    const finding = note.finding;
    const top = marginLayout?.tops.get(finding.id);
    const anchor = marginLayout?.anchors.get(finding.id);
    const hidden = marginLayout !== null && top === undefined;
    const active = activeFindingId === finding.id || expandedFindingId === finding.id;
    const highlight = () => {
      setActiveFindingId(finding.id);
      setLinkedClaimId(finding.claimId ?? null);
    };
    const clearHighlight = () => {
      setActiveFindingId((current) => (current === finding.id ? null : current));
      setLinkedClaimId(null);
    };

    return (
      <li
        className={`margin-note margin-note-${finding.severity}${active ? " margin-note-active" : ""}${
          hidden ? " margin-note-spilled" : ""
        }`}
        key={finding.id}
        {...(top === undefined ? {} : { style: { top: `${top}px` } })}
        ref={(element) => {
          if (element === null) marginNoteRefs.current.delete(finding.id);
          else marginNoteRefs.current.set(finding.id, element);
        }}
      >
        {top === undefined || anchor === undefined ? null : (
          <span
            className="margin-note-elbow"
            aria-hidden="true"
            style={{
              top: `${anchor - top}px`,
              height: `${Math.max(0, MARGIN_NOTE_ATTACH - (anchor - top))}px`,
            }}
          />
        )}
        <button
          className="margin-note-head"
          type="button"
          onClick={() => revealFindingInQueue(finding.id)}
          onMouseEnter={highlight}
          onMouseLeave={clearHighlight}
          onFocus={highlight}
          onBlur={clearHighlight}
        >
          <span className="margin-note-kind">
            <span className="margin-note-severity">
              {finding.severity === "error" ? t`Blocking` : t`Warning`}
            </span>
            {calm ? null : <span className="margin-note-category">{finding.category}</span>}
          </span>
          <span className="margin-note-message">{findingTitle(finding)}</span>
        </button>
        <span className="margin-note-actions">
          {directFindingDecisions.map((decision) => (
            <FindingDecisionButton
              key={decision}
              decision={decision}
              label={decisionLabels()[decision]}
              recorded={finding.decision === decision}
              className="margin-note-action"
              recordedClassName="margin-note-action margin-note-action-recorded"
              disabled={
                findingDecisionsLocked ||
                (decision === "accepted" && acceptUnavailable(finding, decisionContext))
              }
              {...(decision === "accepted" && acceptUnavailable(finding, decisionContext)
                ? { title: ACCEPT_UNAVAILABLE_NOTE() }
                : {})}
              onFocus={highlight}
              onBlur={clearHighlight}
              onChoose={() => decideFinding(finding.id, decision)}
            />
          ))}
          <button
            className="margin-note-action"
            type="button"
            disabled={findingDecisionsLocked}
            onFocus={highlight}
            onBlur={clearHighlight}
            onClick={() => {
              beginOverride(finding);
              revealFindingInQueue(finding.id, "override");
            }}
          >{t`Override`}</button>
        </span>
      </li>
    );
  };

  // One draft line on the sheet. The reading view carries the marks; the editor is present in
  // the markup at all times and revealed when the line is opened, so the line keeps its label.
  const renderDraftBlock = (sectionTitle: string, pair: DraftBlockPair) => {
    const block = pair.block;
    if (block === null) {
      return (
        <div className="editable-block editable-block-removed" key={pair.key}>
          <div className="block-view block-view-removed">
            <del className="redline-del">{pair.text}</del>
          </div>
        </div>
      );
    }

    const sourceState = blockSourceState(block, claimById);
    const isLinked = linkedClaimId !== null && block.claimIds.includes(linkedClaimId);
    const isEditing = editingBlockId === block.id;
    // A line the person added is theirs whole: it carries its own mark, never "edited".
    const isEdited =
      block.added === undefined && (editedBlockIds.has(block.id) || block.edited === true);
    const highlightClaim = () => setLinkedClaimId(block.claimIds[0] ?? null);
    const blockPanelOpen = accomplishmentsFor === `block:${block.id}`;
    const addedLine = addedLines.get(block.id);
    const openLine = () => {
      highlightClaim();
      setEditingBlockId(block.id);
      setOpenedBlockId(block.id);
    };

    return (
      <div
        className={`editable-block editable-block-${sourceState}${
          isLinked ? " editable-block-linked" : ""
        }`}
        key={pair.key}
        ref={(element) => {
          if (element === null) draftBlockShellRefs.current.delete(block.id);
          else draftBlockShellRefs.current.set(block.id, element);
        }}
      >
        {sourceState === "unsourced" || isEdited ? (
          <span className="block-margin">
            {sourceState === "unsourced" ? (
              <span className="block-margin-dot" aria-hidden="true" />
            ) : null}
            {isEdited ? <span className="block-edited-flag">{t`edited`}</span> : null}
          </span>
        ) : null}
        {block.added === undefined ? null : (
          <span className="block-margin">
            <span className="block-edited-flag">{t`added by you`}</span>
          </span>
        )}
        <div className="block-view" hidden={isEditing}>
          <BlockRedline
            previousText={pair.previousText}
            showChanges={showChanges}
            text={draftEdits.text(block.id, block.text)}
          />
        </div>
        {/* The whole line is the affordance. A real control carries the keyboard and pointer
            behaviour, which leaves the marked-up text above it as ordinary document text: a
            button labelled with the line would have flattened the change marks away. */}
        <button
          className="block-open"
          type="button"
          aria-label={t`Edit ${sectionTitle} text`}
          title={t`Edit ${sectionTitle} text`}
          hidden={isEditing || !draftEditable}
          onClick={openLine}
          onFocus={openLine}
          onMouseEnter={highlightClaim}
          onMouseLeave={() => setLinkedClaimId(null)}
        />
        {sourceState === "none" ? null : (
          <span className="sr-only">
            {sourceState === "sourced" ? t`source linked` : t`not linked to candidate materials`}
          </span>
        )}
        <textarea
          aria-label={t`Edit ${sectionTitle}`}
          hidden={!isEditing}
          value={draftEdits.text(block.id, block.text)}
          // One row is the floor; the layout effect grows it to its text.
          rows={1}
          ref={(element) => {
            if (element === null) draftBlockRefs.current.delete(block.id);
            else draftBlockRefs.current.set(block.id, element);
          }}
          onFocus={highlightClaim}
          onBlur={() => {
            setLinkedClaimId(null);
            setEditingBlockId((current) => (current === block.id ? null : current));
            draftEdits.settle(block.id);
          }}
          onMouseEnter={highlightClaim}
          onMouseLeave={() => setLinkedClaimId(null)}
          onChange={(event) => {
            setEditedBlockIds((current) =>
              current.has(block.id) ? current : new Set(current).add(block.id),
            );
            draftEdits.change(block.id, event.target.value);
          }}
        />
        {addedLine === undefined || !draftEditable ? null : (
          <button
            className="block-accomplishments"
            type="button"
            onClick={() =>
              onAction({ type: "remove-added-line", additionId: addedLine.additionId })
            }
          >{t`Remove this line you added`}</button>
        )}
        {/* Under the line last opened, so it survives the editor's blur and a Tab reaches it. */}
        {(accomplishments === undefined && onOpenAccomplishments === undefined) ||
        openedBlockId !== block.id ? null : (
          <button
            className="block-accomplishments"
            type="button"
            aria-expanded={accomplishments === undefined ? undefined : blockPanelOpen}
            // Keeps the editor open under the pointer, so the link does not move before the click.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() =>
              accomplishments === undefined
                ? onOpenAccomplishments?.(draftEdits.text(block.id, block.text))
                : setAccomplishmentsFor(blockPanelOpen ? null : `block:${block.id}`)
            }
          >{t`Not accurate? See the accomplishments behind this line`}</button>
        )}
        {accomplishments === undefined || !blockPanelOpen ? null : (
          <ReviewAccomplishmentsPanel
            line={draftEdits.text(block.id, block.text)}
            jobHeader={jobHeaderOf(state.artifact.sections, block.id)}
            accomplishments={accomplishments}
            onClose={() => setAccomplishmentsFor(null)}
            {...(onOpenAccomplishments === undefined
              ? {}
              : {
                  onOpenProfile: () => onOpenAccomplishments(draftEdits.text(block.id, block.text)),
                })}
            {...(draftEditable
              ? { onUseWording: (text: string) => applyAccomplishmentWording(block.id, text) }
              : {})}
          />
        )}
      </div>
    );
  };

  const renderStartConfirmation = () => {
    if (pendingStart === null) return null;
    // On the simple path the run revises on its own (#3602); Show everything keeps the setting.
    const turnsAutopilotOn =
      redakloopDecides(displayPreference.mode, "autopilot") && state.setup.autopilot !== true;
    const action: typeof pendingStart = turnsAutopilotOn
      ? { ...pendingStart, autopilot: true }
      : pendingStart;
    const { onStart, onCancel } = startConfirmationHandlers(
      action,
      onAction,
      closeStartConfirmation,
    );
    return (
      <StartConfirmation
        summary={startConfirmationSummary(state, {
          action,
          reviewedRequirements: reviewedRequirementsSelection(
            latestBrief,
            state.setup.reviewedOpportunity,
          ),
          ...(startCandidateProfile === undefined
            ? {}
            : { candidateProfile: startCandidateProfile }),
          ...(startModelProfiles === undefined ? {} : { modelProfiles: startModelProfiles }),
          evidencePreview: startEvidence,
        })}
        dialogRef={startConfirmationRef}
        onStart={onStart}
        onCancel={onCancel}
        changeModelsAction={modelSettingsAction}
        {...(modelPairChoice === undefined ? {} : { modelChoice: modelPairChoice(false) })}
        applicationId={startApplicationId}
        turnsAutopilotOn={turnsAutopilotOn}
        modelProfiles={startModelProfiles}
        {...(applyModelPreset === undefined ? {} : { applyModelPreset })}
      />
    );
  };

  // Every action of this workspace, reachable by its name. A command that cannot run stays in
  // the list and says why, because "the button is missing" is not an explanation.
  const renderCommandPalette = () => {
    if (!paletteOpen) return null;
    return (
      <div className="modal-backdrop">
        <div
          className="modal-card palette-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby="command-palette-title"
          ref={paletteDialogRef}
        >
          <div className="palette-header">
            <h2 id="command-palette-title">{t`Commands`}</h2>
            <span className="subtle">{t`Type to narrow · ↑↓ to move · Enter to run · Esc to close`}</span>
          </div>
          <label className="palette-search">
            <span className="sr-only">{t`Filter commands`}</span>
            <input
              className="url-input palette-input"
              type="text"
              placeholder={t`Search commands…`}
              value={paletteQuery}
              autoComplete="off"
              spellCheck={false}
              ref={paletteInputRef}
              onChange={(event) => setPaletteQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  focusPaletteCommand(0);
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  focusPaletteCommand(paletteMatches.length - 1);
                } else if (event.key === "Enter") {
                  // Enter that confirms an input-method candidate belongs to the input method.
                  if (enterIsComposing(event)) return;
                  event.preventDefault();
                  const first = paletteMatches[0];
                  if (first !== undefined) runPaletteCommand(first);
                }
              }}
            />
          </label>
          {paletteMatches.length === 0 ? (
            <p className="palette-empty" role="status">{t`No command matches that search.`}</p>
          ) : (
            <ul className="palette-list">
              {paletteMatches.map((command, index) => (
                <li key={command.id}>
                  <button
                    className="palette-command"
                    type="button"
                    aria-disabled={command.disabledReason !== null}
                    onClick={() => runPaletteCommand(command)}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        focusPaletteCommand(index + 1);
                      } else if (event.key === "ArrowUp") {
                        event.preventDefault();
                        if (index === 0) paletteInputRef.current?.focus();
                        else focusPaletteCommand(index - 1);
                      }
                    }}
                  >
                    <span className="palette-command-label">{command.label}</span>
                    <span className="palette-command-note">
                      {command.disabledReason ?? command.note}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  };

  const renderProviderTransmissionPreflight = (compact = false) => {
    const preflight = state.providerTransmissionPreflight;
    const details = (
      <>
        <dl className="preflight-policy-grid">
          <div>
            <dt>{t`Data class`}</dt>
            <dd>{preflight.dataClass}</dd>
          </div>
          <div>
            <dt>{t`Retention preference`}</dt>
            <dd>{preflight.retentionPreference}</dd>
          </div>
          <div>
            <dt>{t`Author destination`}</dt>
            <dd>
              {preflight.author.company} · {preflight.author.model}
              <br />
              <span>{preflight.author.endpoint}</span>
            </dd>
          </div>
          <div>
            <dt>{t`Critic destination`}</dt>
            <dd>
              {preflight.critic.company} · {preflight.critic.model}
              <br />
              <span>{preflight.critic.endpoint}</span>
            </dd>
          </div>
          <div>
            <dt>{t`Maximum run budget`}</dt>
            <dd>
              {preflight.budget.maxRounds} {t`rounds ·`}{" "}
              {preflight.budget.maxCostUsd === null
                ? t`no cost cap`
                : `$${preflight.budget.maxCostUsd.toFixed(2)}`}{" "}
              ·{" "}
              {preflight.budget.maxDurationMs === null
                ? t`no duration cap`
                : t`${preflight.budget.maxDurationMs} ms`}
            </dd>
          </div>
          <div>
            <dt>{t`Policy fingerprint`}</dt>
            <dd className="policy-fingerprint">{preflight.fingerprint}</dd>
          </div>
        </dl>
        <div className="preflight-scope">
          <strong>{t`Exactly what may be transmitted`}</strong>
          <ul>
            {preflight.transmissionScope.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <strong>{t`Never included`}</strong>
          <ul>
            {preflight.excludedScope.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </>
    );
    if (compact && calm && (!preflight.required || preflight.acknowledged)) {
      return (
        <SetupOption
          viewOnly
          label={t`What is sent`}
          value={
            preflight.required
              ? t`the job, your profile and short quotes from your documents`
              : t`nothing leaves this workspace`
          }
        >
          {details}
        </SetupOption>
      );
    }
    return (
      <section
        className={`provider-preflight${preflight.required && !preflight.acknowledged ? " provider-preflight-required" : ""}`}
        aria-labelledby="provider-preflight-title"
      >
        <div className="section-heading compact">
          <div>
            <p className="eyebrow">{t`Provider transmission preflight`}</p>
            <h2 id="provider-preflight-title">
              {preflight.required ? t`Review data leaving this workspace` : t`Demo remains local`}
            </h2>
          </div>
          <span className="status-tag">
            {preflight.required
              ? preflight.acknowledged
                ? t`Acknowledged`
                : t`Acknowledgement required`
              : t`No network transmission`}
          </span>
        </div>
        {compact ? (
          <>
            {preflight.required ? (
              <p className="preflight-summary">
                {t`The review sends the job, your profile and selected evidence excerpts to`}{" "}
                {preflight.author.company} · {preflight.author.model} {t`(writer) and`}{" "}
                {preflight.critic.company} · {preflight.critic.model} {t`(reviewer), for at most`}{" "}
                {preflight.budget.maxRounds} {t`rounds. Your complete evidence is never sent.`}
              </p>
            ) : null}
            <DisplayFold className="setup-details">
              <summary>{t`See exactly what is sent`}</summary>
              {details}
            </DisplayFold>
          </>
        ) : (
          details
        )}
        {preflight.required && !preflight.acknowledged ? (
          <div className="preflight-acknowledgement">
            <label>
              <input
                type="checkbox"
                checked={policyConfirmed}
                onChange={(event) =>
                  setConfirmedPolicyFingerprint(event.target.checked ? preflight.fingerprint : null)
                }
              />
              <span>{t`I reviewed these destinations, data categories, retention preference, and limits.`}</span>
            </label>
            <button
              className={`button ${compact ? "button-outline" : "button-primary"}`}
              type="button"
              disabled={!policyConfirmed}
              onClick={() =>
                onAction({
                  type: "acknowledge-provider-transmission",
                  fingerprint: preflight.fingerprint,
                })
              }
            >{t`Acknowledge provider transmission`}</button>
          </div>
        ) : preflight.acknowledgedAt === null ? null : (
          <p className="safe-copy">
            {t`Acknowledged at`} {preflight.acknowledgedAt}
          </p>
        )}
      </section>
    );
  };

  if (state.state === "collecting") {
    const reviewedRequirements = reviewedRequirementsSelection(
      latestBrief,
      state.setup.reviewedOpportunity,
    );
    // A draft waits for its review; only the explicit Advanced choice starts from the job text.
    const { draftBrief, rawJobKey } = startRequirementsChoice(
      state.workspaceId,
      latestBrief,
      reviewedRequirements,
      state.setup,
    );
    const startFromJobDescription = rawJobKey !== null && rawJobChoice === rawJobKey;
    const jobSource = requirementsBinding?.jobFromUrl === true ? "approved-page" : "document";
    const startConditions = startChecklist({
      setup: state.setup,
      startFromJobDescription,
      requirementAction: requirementRefusalAction(
        latestBrief,
        reviewedRequirements,
        requirementsBinding?.createOpportunity !== undefined,
      ),
      candidateProfile: startCandidateProfile,
      transmission: state.providerTransmissionPreflight,
      startDisabledReason,
      canOpenProviderSignIn: onOpenSettings !== undefined,
      ...(providerSignInReadiness === undefined ? {} : { providerSignIn: providerSignInReadiness }),
      jobSource,
      draftBrief,
    });
    const startPending = pendingReviewAction?.action === "start";
    const startTooltip = startChecklistTooltip(startConditions);
    const extractRequirements = () => {
      setExtractionSignal((value) => value + 1);
      document
        .getElementById(jobRequirementsExtractionId)
        ?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    };
    const compact = setupSummary !== undefined;
    // The simple path shows the three steps with one button, and every option as a closed line
    // under them (#4038).
    const plainSetup = compact && calm;
    // A job page the service could not read is replaced by the person's paste, kept as the
    // page's copy; extraction then reads that copy instead of the page.
    const jobPastedCopy =
      jobSource === "approved-page" && onSaveJobCopy !== undefined ? (
        <JobCopyActions
          initialPasting
          save={async (text) => {
            await onSaveJobCopy(text);
            extractRequirements();
          }}
        />
      ) : null;
    const jobDescriptionInputs = (
      <>
        {jobPastedCopy}
        <JobDescriptionInputs
          ready={jobStepOffersExtraction(jobSource, state.setup.jobDescriptionReady)}
          url={jobUrl}
          onUrlChange={setJobUrl}
          {...(onSelectFiles === undefined
            ? {}
            : { onChooseFile: () => onSelectFiles("job-description") })}
          {...(onAddUrl === undefined ? {} : { onFetchUrl: () => submitUrl("job-description") })}
        />
      </>
    );
    const requirementsControls = (
      <>
        {latestBrief != null && requirementsBinding !== undefined ? (
          <LatestRequirementsBriefView
            latest={latestBrief}
            action={
              briefOperations === undefined ? null : (
                <OpportunityBriefReviewAction
                  key={briefReviewActionKey(requirementsBinding.workspaceId, latestBrief.briefId)}
                  briefId={latestBrief.briefId}
                  operations={briefOperations}
                  disabled={requirementsBinding.disabled}
                  label={
                    latestBrief.status === "draft" ? t`Review requirements` : t`View requirements`
                  }
                  {...(requirementsBinding.onBriefChanged === undefined
                    ? {}
                    : { onBriefChanged: requirementsBinding.onBriefChanged })}
                />
              )
            }
          />
        ) : null}
        {offersRequirementsExtraction(latestBrief) &&
        jobStepOffersExtraction(jobSource, state.setup.jobDescriptionReady) &&
        !state.setup.reviewedOpportunity &&
        requirementsBinding?.createOpportunity !== undefined ? (
          <div id={jobRequirementsExtractionId}>
            <JobRequirementsExtraction
              key={requirementsBinding.workspaceId}
              binding={requirementsBinding}
              openSignal={extractionSignal}
              automatic={extractsBrief && latestBrief === null && !readOnly}
            />
          </div>
        ) : null}
        {latestBrief == null &&
        state.setup.reviewedOpportunity != null &&
        requirementsBinding !== undefined &&
        briefOperations !== undefined ? (
          <div className="job-extraction">
            <p className="setup-note">
              {t`Requirements reviewed (version`} {state.setup.reviewedOpportunity.version}).
            </p>
            <OpportunityBriefReviewAction
              key={briefReviewActionKey(
                requirementsBinding.workspaceId,
                state.setup.reviewedOpportunity.briefId,
              )}
              briefId={state.setup.reviewedOpportunity.briefId}
              operations={briefOperations}
              disabled={requirementsBinding.disabled}
              label={t`View requirements`}
              {...(requirementsBinding.onBriefChanged === undefined
                ? {}
                : { onBriefChanged: requirementsBinding.onBriefChanged })}
            />
          </div>
        ) : null}
      </>
    );
    const runStartAction = (id: StartActionId) => {
      if (id === "extract-requirements") extractRequirements();
      else if (id === "use-reviewed-requirements") setRawJobChoice(null);
      else if (id === "open-provider-sign-in") onOpenSettings?.();
      else revealStartTarget(startActionTargets[id] ?? []);
    };
    const rawJobDescriptionOption =
      rawJobKey === null ||
      (reviewedRequirements !== null && !(plainSetup && !startFromJobDescription))
        ? null
        : {
            chosen: startFromJobDescription,
            disabled: readOnly || startPending,
            onChange: (chosen: boolean) => setRawJobChoice(chosen ? rawJobKey : null),
          };
    const requirementsSource =
      rawJobKey === null ||
      reviewedRequirements === null ||
      (plainSetup && !startFromJobDescription) ? null : (
        <StartRequirementsSourceView
          selection={reviewedRequirements}
          useJobDescription={startFromJobDescription}
          disabled={startPending}
          onUseJobDescription={() => setRawJobChoice(rawJobKey)}
          onUseReviewed={() => setRawJobChoice(null)}
        />
      );
    const startControls = (
      <>
        <div className="onboarding-footer">
          {plainSetup ? (
            <span className="onboarding-footer-copy">{t`You see what it uses before anything starts.`}</span>
          ) : (
            <>
              <span>{state.setup.fixtureMode ? t`Demo workspace` : t`Real workspace`}</span>
              <span>
                {state.setup.requiredSections.length > 0
                  ? t`Required sections: ${state.setup.requiredSections.join(", ")}`
                  : t`No required sections`}
              </span>
              {renderAutopilotToggle()}
            </>
          )}
          <button
            className="button button-primary"
            type="button"
            disabled={startTooltip !== undefined || startPending}
            title={startTooltip}
            aria-describedby={startChecklistId}
            onClick={() =>
              requestStart(
                startFromJobDescription
                  ? { type: "start", requirementsSource: "job-description" }
                  : { type: "start" },
              )
            }
          >
            {startButtonLabel(startConditions, startPending, plainSetup)}
          </button>
        </div>
        <StartChecklistView
          id={startChecklistId}
          conditions={startConditions}
          errorMessage={errorMessage ?? null}
          readOnly={readOnly}
          unmetOnly={plainSetup}
          isActionDisabled={(id) =>
            id === "extract-requirements" && requirementsBinding?.disabled === true
          }
          onAction={runStartAction}
        />
        {startPending ? (
          <p className="pending-action-status" role="status" aria-live="polite">
            {t`Starting review… Elapsed`}{" "}
            {formatElapsedDuration(pendingReviewAction.elapsedSeconds * 1_000)}
            {t`. Keep this window open while the review starts.`}
          </p>
        ) : null}
      </>
    );
    const pendingOverride = state.setup.pendingWritingPolicyOverride;
    const jobReady = state.setup.jobDescriptionReady;
    const optionsLocked = readOnly || pendingStart !== null || pendingReviewAction !== null;
    const languageOption = documentLanguageChoice?.(optionsLocked);
    const setupOptions = (
      <>
        {plainSetup ? languageOption : null}
        {modelPairChoice?.(optionsLocked)}
        {plainSetup ? null : languageOption}
        {renderProviderTransmissionPreflight(true)}
        {requirementsSource}
        <StartAdvancedOptions
          rawJobDescription={rawJobDescriptionOption}
          policyOverride={{
            reviewed: state.setup.reviewedOpportunity != null,
            pending:
              pendingOverride == null
                ? null
                : {
                    version: pendingOverride.version,
                    checksumLabel: policyChecksumLabel(pendingOverride.checksum),
                  },
            disabled: onSelectFiles === undefined,
            onImport: () => onSelectFiles?.("writing-policy-override"),
          }}
        />
      </>
    );
    return (
      <div className="app-frame">
        <SideRail onOpenSources={null} />
        <main
          className={`app-shell app-shell-single${plainSetup ? " review-calm setup-plain" : ""}`}
        >
          <div className="main-column">
            <PageToolbar navigation={pageNavigation}>
              {/* With Home, the menu holds Settings. */}
              {plainSetup && onOpenHome !== undefined ? null : modelSettingsAction}
              {workspaceNavigationAction}
            </PageToolbar>
            <header className="spine">
              <div className="spine-identity">
                {workspaceTitle ?? <h1 title={workspaceLabel}>{workspaceLabel}</h1>}
                <div className="spine-identity-meta">
                  <span className="state-pill state-collecting">{t`Not started`}</span>
                </div>
              </div>
              <div className="spine-loop" />
              <div className="spine-meta" />
            </header>
            {headerNotice}
            <section
              className={`panel onboarding-panel${plainSetup ? " onboarding-plain" : ""}`}
              aria-labelledby="onboarding-title"
            >
              {compact ? (
                <>
                  {plainSetup ? (
                    <h2 id="onboarding-title" className="sr-only">{t`Get ready to write`}</h2>
                  ) : (
                    <>
                      <p className="eyebrow">{t`Before the review`}</p>
                      <h2 id="onboarding-title">{t`Start the review`}</h2>
                      <p className="onboarding-copy">{t`Finish the three steps in order.`}</p>
                    </>
                  )}
                  <ApplicationStepsView
                    steps={applicationStepStates(startConditions)}
                    {...(applicationName === undefined ? {} : { applicationName })}
                    content={{
                      job: (
                        <>
                          <ApplicationJobStep
                            id={startJobCardId}
                            ready={jobReady}
                            source={jobSource}
                            {...(openJobReplacementDialog === undefined || readOnly
                              ? {}
                              : { onReplace: openJobReplacementDialog })}
                          >
                            {jobDescriptionInputs}
                            {requirementsControls}
                          </ApplicationJobStep>
                          {replacementDraft === null || onReplaceJob === undefined ? null : (
                            <ReplaceJobDialog
                              initialDraft={replacementDraft}
                              replaceJob={onReplaceJob}
                              onReplaced={extractReplacedJob}
                              onClose={() => setReplacementDraft(null)}
                            />
                          )}
                        </>
                      ),
                      profile: setupSummary,
                      review: plainSetup ? (
                        startControls
                      ) : (
                        <>
                          {setupOptions}
                          {startControls}
                        </>
                      ),
                    }}
                  />
                  {plainSetup ? (
                    <section className="setup-options" aria-label={t`Options for this CV`}>
                      {setupOptions}
                    </section>
                  ) : null}
                </>
              ) : (
                <>
                  <p className="eyebrow">{t`Before the first run`}</p>
                  <h2 id="onboarding-title">{t`Bring your career evidence into the loop`}</h2>
                  <p className="onboarding-copy">{t`Add the career evidence Redakloop is allowed to use. Your files stay in this workspace. Redakloop will not invent missing experience or start an agent run until the target job and career evidence are present.`}</p>
                  <div className="setup-grid">
                    <article
                      id={startJobCardId}
                      className={`setup-card${jobReady ? " setup-card-ready" : ""}`}
                    >
                      <div className="setup-card-head">
                        <span className={`setup-state${jobReady ? " setup-state-ready" : ""}`}>
                          {jobReady ? t`Ready` : t`Required`}
                        </span>
                      </div>
                      <strong>{t`Target job description`}</strong>
                      <span>{jobReady ? t`Ready for review` : t`Required input missing`}</span>
                      {jobDescriptionInputs}
                      {requirementsControls}
                    </article>
                    <article
                      className={`setup-card${state.setup.writingPolicyStatus === "active" ? " setup-card-ready" : ""}`}
                    >
                      <div className="setup-card-head">
                        <span
                          className={`setup-state${state.setup.writingPolicyStatus === "active" ? " setup-state-ready" : ""}`}
                        >
                          {state.setup.writingPolicyStatus === "active"
                            ? t`Active`
                            : state.setup.writingPolicyStatus === "unavailable"
                              ? t`Needs attention`
                              : t`Optional`}
                        </span>
                      </div>
                      <strong>{t`Writing policy`}</strong>
                      <span>
                        {state.setup.writingPolicyStatus === "unavailable"
                          ? t`The configured policy cannot be read; replace it before starting`
                          : state.setup.writingPolicy === null
                            ? t`Add explicit rules for both author and critic`
                            : t`Applied as ${state.setup.writingPolicy.version}`}
                      </span>
                      <span className="setup-note">{t`Policy content stays local to this workspace and is kept separate from career evidence. Runs record only its version and checksum in ordinary review status.`}</span>
                      {state.setup.writingPolicy === null ? null : (
                        <span className="setup-retrieval-status" role="status">
                          {t`Current checksum`}{" "}
                          {policyChecksumLabel(state.setup.writingPolicy.checksum)}
                        </span>
                      )}
                      {(state.setup.writingPolicyHistory?.length ?? 0) > 0 ? (
                        <span className="setup-retrieval-status" role="status">
                          {t`History:`}{" "}
                          {state.setup.writingPolicyHistory
                            ?.map(
                              (policy) =>
                                `${policy.version} (${policyChecksumLabel(policy.checksum)})`,
                            )
                            .join(" · ")}
                        </span>
                      ) : null}
                      <button
                        className="button button-quiet"
                        type="button"
                        disabled={onSelectFiles === undefined}
                        onClick={() => onSelectFiles?.("writing-policy")}
                      >
                        {state.setup.writingPolicyStatus === "none"
                          ? t`Choose policy file`
                          : t`Replace policy`}
                      </button>
                      {writingPolicyAction}
                      <button
                        className="button button-outline"
                        type="button"
                        disabled={
                          onSelectFiles === undefined || state.setup.reviewedOpportunity == null
                        }
                        title={
                          state.setup.reviewedOpportunity == null
                            ? t`Review an opportunity before importing an override.`
                            : t`Import a policy version for this reviewed opportunity without changing the global policy.`
                        }
                        onClick={() => onSelectFiles?.("writing-policy-override")}
                      >{t`Import opportunity override`}</button>
                      {state.setup.reviewedOpportunity == null ? (
                        <span className="setup-retrieval-status">{t`Review an opportunity before importing an override.`}</span>
                      ) : null}
                      {state.setup.pendingWritingPolicyOverride == null ? null : (
                        <span className="setup-retrieval-status" role="status">
                          {t`Selected override`} {state.setup.pendingWritingPolicyOverride.version}{" "}
                          ({policyChecksumLabel(state.setup.pendingWritingPolicyOverride.checksum)}
                          {t`) bound to brief`}{" "}
                          {state.setup.pendingWritingPolicyOverride.opportunityBrief.briefId} {t`v`}
                          {state.setup.pendingWritingPolicyOverride.opportunityBrief.version}.
                        </span>
                      )}
                      <span className="setup-note">{t`Importing an opportunity override does not change the global policy.`}</span>
                    </article>
                  </div>
                  {renderProviderTransmissionPreflight()}
                  {profilePanel}
                  {requirementsSource}
                  <StartAdvancedOptions rawJobDescription={rawJobDescriptionOption} />
                  {startControls}
                </>
              )}
            </section>
            {afterReview}
          </div>
        </main>
        {renderStartConfirmation()}
      </div>
    );
  }

  const shownUnresolvedCount = filteredFindings.filter(isUnresolvedFinding).length;
  const queueFilters = shownQueueFilters(
    findingQueueFilters(),
    (filter) => findingQueueFilterCount(queueCounts, filter.id),
    findingFilter,
    !calm,
    queueFindings,
  );
  // An approved CV with nothing open says so in its chip and its download card.
  const approvedAndClear =
    state.approval === "approved" &&
    !reviewWorking &&
    state.findings.every((f) => !isUnresolvedFinding(f));
  // Once approved, what is left is the download, so it leads the panel, or the page when stacked.
  const gateFirst = state.approval === "approved" && !comparing;
  // The gate's blocker line, actions and Details stay on screen however long the queue grows.
  const gate = (
    <ReviewFooter
      inline={gateFirst && stacked}
      blocker={
        comparing
          ? comparingRunsBlocker()
          : draftEdits.unsaved && draftEditable
            ? savingEditsBlocker()
            : (endBoxBlocker ?? gateBlocker)
      }
      readOnly={!approvalOpen}
      runningRound={
        comparing
          ? null
          : footerRunningRound({
              state,
              sentDirection,
              busy: pendingReviewAction !== null,
              stopping: pendingReviewAction?.action === "stop",
              transmissionReady,
              onStop: () => onAction({ type: "stop" }),
              onResume: () => onAction({ type: "resume" }),
              onShowProgress: showRunPanel,
            })
      }
      errorMessage={approvalExportErrorVisible ? (errorMessage ?? null) : null}
      statusLine={`Artifact: ${state.approval === "approved" ? "approved" : "not approved"} · Export: ${state.exportPath !== null ? "exported" : state.state === "exported" ? "exported, file not found" : "not exported"} · Validation: ${validationLabel}`}
      detail={
        !hasArtifact ? (
          <p className="warning-copy">{t`Approval and export are unavailable until the author produces a valid draft.`}</p>
        ) : roundLimitRecovery ? (
          <p className="warning-copy">
            {t`Round`} {state.round} {t`was opened after the configured maximum of`} {maximumRounds}
            {t`, before any new draft or critique was produced. Version`} {state.artifact.version}{" "}
            {t`and its completed Round`} {state.round - 1} {t`critique are still intact.`}
          </p>
        ) : runInProgress ? (
          <p className="setup-note">{t`Approval opens when the review pauses for you.`}</p>
        ) : !state.reviewComplete ? (
          <p className="warning-copy">
            {runStatusLine?.label}. {runStatusLine?.detail}
          </p>
        ) : endBox !== null && endBoxBlocker !== null ? (
          <p className="setup-note">{reviewEndBoxText(endBox, false).detail}</p>
        ) : blockingFindings.length > 0 ? (
          <p className="warning-copy">
            {state.approval === "approved"
              ? plural(blockingFindings.length, {
                  one: "# blocking finding remains unresolved after approval.",
                  other: "# blocking findings remain unresolved after approval.",
                })
              : acceptedBlockingFindings.length > 0
                ? t`Request a revision for ${countedNouns.acceptedBlockingFinding(acceptedBlockingFindings.length)}, or reject or override the finding if it does not apply.`
                : t`Resolve or override ${countedNouns.blockingFinding(blockingFindings.length)} before approval.`}
          </p>
        ) : knownGapOverride !== null && state.approval !== "approved" ? (
          <p className="warning-copy">{t`The final CV checks fail only on the gaps you marked as known. Approving records your reasons as the override.`}</p>
        ) : setAsideOverride !== null && state.approval !== "approved" ? (
          <p className="warning-copy">{t`The final CV checks fail only on findings you set aside. Approving records your decisions as the override.`}</p>
        ) : approvalReadiness?.applicationReady === false &&
          editNote !== null &&
          state.approval !== "approved" ? (
          <p className="warning-copy">
            {t`Before your edits, the final CV checks failed:`}{" "}
            {formatReadinessBlockers(approvalReadiness.blockers).join("; ")}
            {t`. Approving checks the edited version again; a check that still fails then needs an override.`}
          </p>
        ) : approvalReadiness?.applicationReady === false && state.approval !== "approved" ? (
          <div className="warning-copy">
            <p>
              {t`Final CV checks block approval:`}{" "}
              {formatReadinessBlockers(approvalReadiness.blockers).join("; ")}.
            </p>
            <p>
              {approvalReadinessNextStep({
                decidedBlocking: decidedBlockingFindings(state.findings),
                revisionAvailable: !noRevision,
              })}
            </p>
            <p>{approvalReadinessGuidance}</p>
          </div>
        ) : warnings.length > 0 ? (
          <p className="warning-copy">
            {plural(warnings.length, {
              one: "Approval is available with # unresolved non-blocking warning. It remains visible after approval.",
              other:
                "Approval is available with # unresolved non-blocking warnings. They remain visible after approval.",
            })}
          </p>
        ) : state.state === "provider-error" ? (
          <p className="warning-copy">{t`No unresolved blocking findings; provider recovery remains before approval.`}</p>
        ) : (
          <p className="safe-copy">{t`No unresolved blocking findings. The final decision remains yours.`}</p>
        )
      }
      conditions={gateConditions}
      editNote={editNote}
      detailsOpen={gateDetailsOpen}
      onDetailsOpenChange={setGateDetailsOpen}
      recovery={
        roundLimitRecovery
          ? {
              round: state.round - 1,
              disabled: chosenRunOpen || pendingReviewAction !== null,
              onRecover: () => onAction({ type: "recover-round-limit" }),
            }
          : null
      }
      approve={
        endBox?.kind === "ready" && endBoxBlocker !== null
          ? {
              disabled: endBoxDisabled || pendingReviewAction !== null,
              onApprove: runEndBoxAction,
            }
          : {
              disabled: !canApprove || pendingReviewAction !== null,
              onApprove: approveArtifact,
            }
      }
      setAside={
        setAside === null
          ? null
          : {
              summary: setAside,
              open: setAsideOpenRunId === state.runId,
              onOpenChange: (open) => setSetAsideOpenRunId(open ? state.runId : null),
              disabled: !canApprove || pendingReviewAction !== null,
              onConfirm: approveNow,
            }
      }
      override={
        canOverrideReadiness
          ? {
              open: readinessOverrideOpen,
              onOpenChange: setReadinessOverrideOpen,
              reason: readinessOverrideReason,
              onReasonChange: (reason) =>
                setReadinessOverrideDraft({ key: readinessOverrideKey, reason }),
              disabled: pendingReviewAction !== null,
              pending: pendingReviewAction?.action === "approve",
              onSubmit: (reason) =>
                onAction({ type: "approve", readinessOverrideRationale: reason }),
            }
          : null
      }
      revision={{
        disabled:
          chosenRunOpen ||
          state.state !== "awaiting-approval" ||
          !state.reviewComplete ||
          noRevision ||
          !transmissionReady ||
          pendingReviewAction !== null,
        onRequest: requestRevision,
        extraRound,
        direction: revisionDirection,
        directionsUnavailable,
        unavailableReason: lastingRevisionBlock,
        onDirectionChange: (text) => setRevisionDirectionDraft({ key: revisionDirectionKey, text }),
      }}
      exportAction={{
        disabled: !canExport,
        again: state.state === "exported",
        pathLabel:
          state.exportPath ??
          (!state.reviewComplete
            ? t`Unavailable until independent critique completes`
            : state.state === "exported"
              ? MISSING_EXPORT_LABEL()
              : canExport
                ? t`Available now`
                : state.state === "approved"
                  ? t`Unavailable while another action is pending`
                  : t`Available after approval`),
        pendingSeconds: exportPending ? pendingReviewAction.elapsedSeconds : null,
        format: exportFormat,
        onFormatChange: setExportFormat,
        template: exportTemplate,
        onTemplateChange: setExportTemplate,
        note: state.exportNote ?? null,
        downloads: exportsDownload,
        onExport: () => onAction(exportReviewAction(exportFormat, exportTemplate)),
        ...(loadExportPreview === undefined ? {} : { onPreview: () => setExportPreviewOpen(true) }),
      }}
    />
  );
  const exportPreview =
    exportPreviewOpen && loadExportPreview !== undefined ? (
      <ExportPreviewDialog
        workspaceId={state.workspaceId}
        runId={state.runId}
        format={exportFormat}
        template={exportTemplate}
        onFormatChange={setExportFormat}
        onTemplateChange={setExportTemplate}
        load={loadExportPreview}
        exportDisabled={!canExport}
        onExport={() => {
          setExportPreviewOpen(false);
          onAction(exportReviewAction(exportFormat, exportTemplate));
        }}
        onClose={() => setExportPreviewOpen(false)}
      />
    ) : null;

  return (
    <div className="app-frame">
      <SideRail onOpenSources={openTraceability} onOpenFindings={openFindings} />
      <main
        className={`app-shell app-shell-resizable${calm ? " review-calm" : ""}${writing === null ? "" : hasArtifact ? " review-writing" : " review-writing review-writing-first"}${comparing ? " app-shell-comparing" : sidePanel.collapsed ? " app-shell-side-collapsed" : ""}`}
        style={
          sidePanel.width === null
            ? undefined
            : ({ "--side-panel-width": `${sidePanel.width}px` } as CSSProperties)
        }
      >
        {renderCommandPalette()}
        {renderStartConfirmation()}
        <RunDetailsDrawer
          id={runDetailsId}
          open={runDetailsOpen}
          onClose={closeRunDetails}
          returnFocusRef={runDetailsButtonRef}
          state={state}
          describeState={stateLabel}
          {...(onLoadRunTrace === undefined ? {} : { loadTrace: onLoadRunTrace })}
          {...(onLoadRunRequirementEvidence === undefined
            ? {}
            : { loadRequirementEvidence: onLoadRunRequirementEvidence })}
          start={
            readOnly
              ? null
              : {
                  disabled:
                    !transmissionReady ||
                    startDisabledReason !== null ||
                    pendingReviewAction !== null,
                  pending: pendingReviewAction?.action === "start",
                  blockedReason: startDisabledReason,
                  onStart: () => {
                    // The start confirmation is its own dialog, so this one closes first.
                    closeRunDetails();
                    requestStart({ type: "start" });
                  },
                }
          }
          autopilot={renderAutopilotToggle()}
        />
        <div className="main-column">
          <PageToolbar navigation={pageNavigation}>
            {/* With Home, the menu holds Settings. */}
            {onOpenHome === undefined ? modelSettingsAction : null}
            {workspaceNavigationAction}
          </PageToolbar>
          <header className="spine">
            <div className="spine-identity">
              {workspaceTitle ?? <h1 title={workspaceLabel}>{workspaceLabel}</h1>}
              <div className="spine-identity-meta">
                <ReviewStatusChip state={state.state} />
                <span className="meta-chip">
                  {t`Round`} {state.round}
                </span>
              </div>
            </div>
            <div className="spine-loop">
              <RunStageTrack state={state} />
            </div>
            <div className="spine-meta">
              <RunSwitcher
                runs={state.applicationRuns}
                viewedRunId={state.runId}
                onOpenRun={onOpenRun}
                onCompareRun={runComparison.compareWith}
              />
              <RunDetailsButton
                summary={runDetailsSummary(state)}
                open={runDetailsOpen}
                controls={runDetailsId}
                buttonRef={runDetailsButtonRef}
                onOpen={openRunDetails}
              />
              <div className="spine-versions">
                {state.previousArtifact === null ? null : (
                  <span className="spine-version">
                    {t`v`}
                    {state.previousArtifact.version}
                  </span>
                )}
                <span className="spine-version spine-version-current">
                  {t`v`}
                  {state.artifact.version}
                </span>
              </div>
              <div className="spine-cost">
                <span className="numeric" title={costLabel.explanation}>
                  {costLabel.text}
                  {state.budgetUsd === null ? "" : ` / $${state.budgetUsd.toFixed(2)}`}
                </span>
                {budgetRatio === null ? null : (
                  <span
                    className={`cost-meter${budgetRatio > 0.75 ? " cost-meter-high" : ""}`}
                    aria-hidden="true"
                  >
                    <span style={{ width: `${Math.round(budgetRatio * 100)}%` }} />
                  </span>
                )}
              </div>
            </div>
          </header>
          {headerNotice}
          <EarlierRunNotice
            earlierRun={state.earlierRun}
            onBackToLatest={onOpenRun === undefined ? undefined : () => onOpenRun(null)}
          />

          {state.state === "stopped" && !readOnly ? (setupSummary ?? profilePanel) : null}

          {errorMessage && !approvalExportErrorVisible ? (
            <div className="error-banner" role="alert">
              <p>{errorMessage}</p>
            </div>
          ) : null}

          {state.state === "provider-error" && state.providerFailure !== null ? (
            <section
              className={`panel provider-failure-panel${state.providerFailure.automaticRetry ? " provider-failure-retrying" : ""}`}
              role={state.providerFailure.automaticRetry ? "status" : "alert"}
              aria-label={t`provider failure`}
            >
              <p className="eyebrow">
                {providerRecoveryEyebrow(providerRecoveryKind(state.providerFailure))}
              </p>
              <h2>{providerFailureHeadline(state.providerFailure)}</h2>
              <ServiceCreditLine failure={state.providerFailure} />
              <p className="subtle">
                {state.providerFailure.provider} · {state.providerFailure.model} ·{" "}
                {failedCallLabel(state.providerFailure)} {t`· attempt`}{" "}
                {state.providerFailure.attempt} {t`of`} {state.providerFailure.maxAttempts}
              </p>
              {state.providerFailure.diagnostics.length > 0 ? (
                <div className="provider-diagnostics">
                  <strong>{t`Validation details`}</strong>
                  <ul>
                    {state.providerFailure.diagnostics.map((diagnostic) => (
                      <li key={`${diagnostic.code}:${diagnostic.path}`}>
                        {diagnostic.path === "" ? t`response` : diagnostic.path}: {diagnostic.code}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {readOnly ? null : (
                <div className="approval-actions">
                  {state.providerFailure.availableActions.includes("retry") ? (
                    <button
                      className="button button-primary"
                      type="button"
                      disabled={
                        !transmissionReady || retryRemainingMs > 0 || pendingReviewAction !== null
                      }
                      onClick={() => onAction({ type: "resume" })}
                    >
                      {retryRemainingMs > 0
                        ? t`Retry ${state.providerFailure.step} in ${retryWaitLabel(retryRemainingMs)}`
                        : t`Retry ${state.providerFailure.step}`}
                    </button>
                  ) : null}
                  {state.providerFailure.availableActions.includes("return-to-review") ? (
                    <button
                      className="button button-outline"
                      type="button"
                      onClick={() => onAction({ type: "recover-to-review" })}
                    >{t`Return to review`}</button>
                  ) : null}
                  {state.providerFailure.availableActions.includes("stop") ? (
                    <ProviderFailureStopButton
                      confirm={state.providerFailure.automaticRetry}
                      onStop={() => onAction({ type: "stop" })}
                    />
                  ) : null}
                </div>
              )}
              {state.providerFailure.automaticRetry ? (
                <p className="pending-action-status" role="status" aria-live="polite">
                  {automaticRetryLine(state.providerFailure, retryRemainingMs)}
                </p>
              ) : retryRemainingMs > 0 && state.providerFailure.retryAvailable ? (
                <p className="pending-action-status" role="status" aria-live="polite">
                  {t`Retry is paused until the provider retry window opens (`}
                  {retryWaitLabel(retryRemainingMs)}).
                </p>
              ) : !state.providerFailure.availableActions.some((action) => action !== "stop") ? (
                <p className="subtle">{noRetryLine(state.providerFailure)}</p>
              ) : null}
            </section>
          ) : null}

          {state.providerTransmissionPreflight.required &&
          !state.providerTransmissionPreflight.acknowledged
            ? renderProviderTransmissionPreflight()
            : null}

          {gateFirst && stacked ? gate : null}
          {endBox === null || comparing ? null : (
            <ReviewEndBoxView
              box={endBox}
              downloads={redakloopDecides(displayPreference.mode, "export-format")}
              busy={pendingReviewAction !== null}
              disabled={endBoxDisabled}
              onAction={runEndBoxAction}
              checkReasons={
                endBox.kind === "checks" && approvalReadiness !== null
                  ? compactReadinessBlockers(
                      approvalReadiness.blockers,
                      relevanceScope(state.coverage),
                    )
                  : []
              }
              setAside={
                readOnly || endBox.kind !== "ended" || state.setAside === undefined
                  ? null
                  : {
                      value: state.setAside,
                      onChange: (aside) => onAction({ type: "set-aside", aside }),
                    }
              }
              newReview={
                readOnly ||
                !(endBox.kind === "ended" || (endBox.kind === "points" && endBox.noRevision))
                  ? null
                  : {
                      disabled:
                        !transmissionReady ||
                        startDisabledReason !== null ||
                        pendingReviewAction !== null,
                      pending: pendingReviewAction?.action === "start",
                      blockedReason: startDisabledReason,
                      onStart: () => requestStart({ type: "start" }),
                    }
              }
            />
          )}
          {writing === null ? null : (
            <WritingProgress
              steps={writing}
              elapsedMs={state.execution.elapsedMs}
              onStop={() => onAction({ type: "stop" })}
              stopping={pendingReviewAction?.action === "stop"}
            />
          )}
          <section
            hidden={comparing || writing !== null || endBox !== null || (calm && approvedAndClear)}
            className={`validation-banner validation-${reviewWorking ? "in-progress" : findingSummary.status}`}
            aria-label={t`validation status`}
            role="status"
            aria-live="polite"
          >
            <strong>{validationLabel}</strong>
            <span>
              {reviewWorking
                ? runStatusLine?.detail
                : !hasArtifact
                  ? noDraftGuidance(state.state).detail
                  : roundLimitRecovery
                    ? t`Round ${state.round} exceeded the ${maximumRounds}-round limit before any provider work began. Return to reviewed Round ${state.round - 1}; its draft and critique remain intact.`
                    : approvalReadiness?.applicationReady === false &&
                        state.approval !== "approved" &&
                        editNote !== null
                      ? t`The reviewed version failed the final CV checks. Approving makes a new version with your edits and checks it again; a check that still fails then needs a recorded reason.`
                      : approvalReadiness?.applicationReady === false &&
                          state.approval !== "approved"
                        ? t`Final CV checks for this artifact are not met. This score does not confirm a candidate gap; token matching can miss equivalent phrasing. Review the requirements and coverage evidence, then revise or approve it with a recorded reason.`
                        : !state.reviewComplete
                          ? runStatusLine?.detail
                          : findingSummary.status === "blocked"
                            ? t`Approval is unavailable until every blocking finding is resolved or explicitly overridden.`
                            : findingSummary.status === "warnings"
                              ? t`Approval remains your decision; unresolved warnings will stay visible in the review history.`
                              : t`All findings have a recorded decision.`}
            </span>
            {hasArtifact ||
            reviewWorking ||
            readOnly ||
            noDraftGuidance(state.state).kind !== "ended" ? null : (
              <button
                className="button button-outline"
                type="button"
                disabled={
                  !transmissionReady || startDisabledReason !== null || pendingReviewAction !== null
                }
                title={startDisabledReason ?? undefined}
                onClick={() => requestStart({ type: "start" })}
              >{t`Start a new review`}</button>
            )}
          </section>

          {runComparison.active === null ? null : (
            <RunComparisonView
              comparison={runComparison.active}
              state={state}
              onSwap={runComparison.swap}
              onClose={runComparison.close}
              {...(onSaveMarkdownFile === undefined ? {} : { onSaveMarkdown: onSaveMarkdownFile })}
              {...(onChooseRun === undefined ? {} : { onChooseRun })}
            />
          )}
          {/* A jump target, so "go to the draft" can land focus here and not only scroll. */}
          <section
            hidden={comparing}
            className="review-column"
            aria-label={t`artifact review`}
            id="artifact-review"
            tabIndex={-1}
            ref={reviewColumnRef}
          >
            {/* The hint waits for a draft and a paused review: decisions first, then the export. */}
            {hasArtifact && !reviewWorking && endBox === null ? (
              <ScreenHint screen={state.approval === "approved" ? "approved" : "review"} />
            ) : null}
            <div className="doc-toolbar">
              {hasArtifact ? (
                <div className="section-heading">
                  <h2>
                    {t`Version`} {state.artifact.version}
                  </h2>
                </div>
              ) : null}
              {/* What the draft was written from: Run details says it too, so it waits there. */}
              {calm ? null : (
                <section className="retrieval-strip" aria-label={t`evidence retrieval status`}>
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
                    <path
                      d="M4 7h16M4 12h16M4 17h9"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                    />
                  </svg>
                  <strong>
                    {evidenceMode?.kind === "full-source" ? t`Full source` : t`Evidence retrieval`}
                  </strong>
                  <span role="status">
                    {evidenceMode !== undefined
                      ? evidenceMode.stripStatus
                      : state.setup.retrievalStatus === "matched"
                        ? t`${plural(state.setup.selectedEvidenceChunkCount, { one: "# relevant excerpt", other: "# relevant excerpts" })} selected from ${plural(state.setup.selectedEvidenceSourceCount, { one: "# career-evidence source", other: "# career-evidence sources" })}`
                        : state.setup.retrievalStatus === "fallback"
                          ? plural(state.setup.selectedEvidenceChunkCount, {
                              one: "No lexical match; using # bounded fallback excerpt from career evidence",
                              other:
                                "No lexical match; using # bounded fallback excerpts from career evidence",
                            })
                          : state.setup.retrievalStatus === "not-indexed"
                            ? notIndexedRetrievalText(state)
                            : state.setup.retrievalStatus === "no-query"
                              ? t`The job description has no searchable role terms`
                              : t`Retrieval readiness is unavailable`}
                  </span>
                </section>
              )}
              <div className="doc-toolbar-views">
                {calm && !hasPreviousArtifact ? null : (
                  <fieldset className="view-toggle">
                    <legend className="sr-only">{t`Draft view`}</legend>
                    <button
                      className="view-toggle-option"
                      type="button"
                      aria-pressed={!showChanges}
                      title={t`Read the draft as it stands, without change marks`}
                      onClick={() => setDraftView("full")}
                    >{t`Full draft`}</button>
                    <button
                      className="view-toggle-option"
                      type="button"
                      aria-pressed={showChanges}
                      disabled={changesReason !== null}
                      title={
                        changesReason ?? t`Mark every word that changed since the previous version`
                      }
                      onClick={() => setDraftView("changes")}
                    >{t`Changes only`}</button>
                  </fieldset>
                )}
                {state.previousArtifact === null ? (
                  calm ? null : (
                    <span className="empty-state doc-toolbar-empty">{t`This is the first artifact version.`}</span>
                  )
                ) : (
                  <button
                    className="button button-quiet doc-compare-toggle"
                    type="button"
                    aria-pressed={compareVisible}
                    onClick={() => setCompareOpen((current) => !current)}
                  >
                    {t`Compare with v`}
                    {state.previousArtifact.version}
                  </button>
                )}
              </div>
              <div className="doc-toolbar-actions">
                {/* The job inputs leave the screen once a run starts; the Job tab keeps the job
                  beside the draft, and this says where it is (#1832). */}
                {onReadJob === undefined ? null : (
                  <button
                    className="button button-outline doc-toolbar-job"
                    type="button"
                    title={t`The job this draft is written for, under the Job tab. A different job needs a new application.`}
                    onClick={showJob}
                  >{t`Read the job`}</button>
                )}
                {/* The Prepare panel sits folded under the draft; this opens it and goes there (#2578). */}
                {afterReview === undefined || !hasApplicationPanel ? null : (
                  <button
                    className="button button-outline doc-toolbar-prepare"
                    type="button"
                    title={t`Open the Prepare panel under the draft to write a cover letter or interview questions for this application.`}
                    onClick={requestApplicationPanel}
                  >{t`Cover letter or interview`}</button>
                )}
                {headingInToolbar ? draftVersionActions : null}
              </div>
              {/* While the draft is open for edits, the note waits for the first edit. */}
              {draftEditable && editNote === null && !draftEdits.unsaved ? null : (
                <span className="subtle doc-toolbar-note">
                  {chosenRunOpen
                    ? t`This draft is approved and exported as it is.`
                    : readOnly
                      ? t`This run is read-only.`
                      : state.approval === "approved"
                        ? t`This draft is approved; edits are closed.`
                        : !draftEditable
                          ? t`You can edit the draft once this round finishes.`
                          : t`Your edits apply when you approve; the critic won't review them.`}
                </span>
              )}
            </div>

            <KeptVersionNote kept={state.keptVersion} />
            <div
              className={`doc-grid${compareVisible ? " doc-grid-compare" : ""}`}
              hidden={!hasArtifact}
              ref={docGridRef}
              style={
                {
                  "--compare-split": compareSplit,
                  ...draftWidthStyle(draftWidth.width, compareVisible),
                } as CSSProperties
              }
            >
              {compareVisible && state.previousArtifact !== null ? (
                <div className="diff-column">
                  <div className="pane-heading">
                    <span>
                      {state.keptVersion == null ? t`Previous version` : t`Version set aside`}
                    </span>
                    <span className="pane-heading-end">
                      <span>
                        {t`v`}
                        {state.previousArtifact.version}
                      </span>
                      {state.runId === "pending" ? null : (
                        <DraftVersionActions
                          artifact={state.previousArtifact}
                          runId={state.runId}
                        />
                      )}
                    </span>
                  </div>
                  <article className="artifact-pane previous-pane">
                    {state.previousArtifact.sections.map((section) => (
                      <section className="artifact-section" key={section.id}>
                        <h3>{section.title}</h3>
                        {section.blocks.map((block) => (
                          <p className={block.type === "bullet" ? "bullet" : ""} key={block.id}>
                            {block.text}
                          </p>
                        ))}
                      </section>
                    ))}
                  </article>
                </div>
              ) : null}
              {compareVisible && state.previousArtifact !== null ? (
                <CompareSplitHandle
                  split={compareSplit}
                  onSplitChange={setCompareSplit}
                  gridRef={docGridRef}
                />
              ) : null}
              <div className="diff-column diff-column-current">
                <div className="pane-heading" hidden={headingInToolbar}>
                  <span>{t`Current draft`}</span>
                  <span className="pane-heading-end">
                    <span>
                      {t`v`}
                      {state.artifact.version} · {draftPaneMode}
                    </span>
                    {headingInToolbar ? null : draftVersionActions}
                  </span>
                </div>
                {/* The sheet: the document itself, on the desk, with the critique written in
                    its right margin. The margin follows the paper in DOM order on purpose —
                    reading down the draft must not tab through five controls per finding
                    before reaching the next sentence. */}
                <div className="sheet-stage">
                  <article className="artifact-pane current-pane sheet" ref={sheetRef}>
                    {draftSections.map((section) => {
                      // The full draft is what stands now, so removed lines belong to the redline.
                      const blocks = showChanges
                        ? section.blocks
                        : section.blocks.filter((pair) => pair.block !== null);
                      if (blocks.length === 0) return null;
                      return (
                        <section
                          className={`artifact-section${
                            section.removed ? " artifact-section-removed" : ""
                          }`}
                          key={section.key}
                        >
                          <h3>{section.title}</h3>
                          {blocks.map((pair) => renderDraftBlock(section.title, pair))}
                        </section>
                      );
                    })}
                  </article>
                  {compareVisible ? null : (
                    <DraftWidthHandle
                      width={draftWidth.reportedWidth}
                      maximum={draftWidth.maximum}
                      onWidthChange={draftWidth.choose}
                      onReset={draftWidth.reset}
                      onMeasure={draftWidth.measure}
                    />
                  )}
                  <div
                    className="sheet-margin"
                    ref={marginColumnRef}
                    {...(marginLayout === null
                      ? {}
                      : { style: { height: `${marginLayout.columnHeight}px` } })}
                  >
                    <ul
                      className={`margin-notes${marginLayout === null ? "" : " margin-notes-placed"}`}
                      aria-label={t`Findings in the draft margin`}
                    >
                      {marginNotes.map((note) => renderMarginNote(note))}
                    </ul>
                    {marginLayout !== null && marginLayout.overflow.length > 0 ? (
                      <button
                        className="margin-more"
                        type="button"
                        onClick={() => {
                          const first = marginLayout.overflow[0];
                          if (first !== undefined) revealFindingInQueue(first);
                        }}
                      >
                        +{marginLayout.overflow.length} {t`more in the queue`}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            {!readOnly &&
            !reviewWorking &&
            endBox === null &&
            (state.state === "approved" || state.state === "exported") ? (
              <NewReviewOffer
                author={state.providerTransmissionPreflight.author.model}
                critic={state.providerTransmissionPreflight.critic.model}
                disabled={
                  !transmissionReady ||
                  startDisabledReason !== null ||
                  pendingReviewAction !== null ||
                  !canStartNewReview(state)
                }
                pending={pendingReviewAction?.action === "start"}
                blockedReason={startDisabledReason}
                onStart={() => requestStart({ type: "start" })}
              />
            ) : null}
            {/* Traceability is an inspection, not a third copy of the draft: it stays one
                disclosure away, closed until a reviewer asks where wording came from. */}
            <section
              className="claims-panel"
              aria-label={t`claim to source inspection`}
              hidden={!hasArtifact}
            >
              <DisplayFold className="claims-disclosure" ref={traceabilityRef}>
                <summary className="claims-disclosure-summary" ref={traceabilitySummaryRef}>
                  <span className="claims-disclosure-title">
                    <span className="eyebrow">{t`Traceability`}</span>
                    <h2>{t`Claims and career evidence`}</h2>
                  </span>
                  <span className="subtle">{t`Source links show where wording came from; they do not independently verify it.`}</span>
                </summary>
                <div className="claim-list">
                  {state.artifact.claims.map((claim) => {
                    const draftBlockId = claimBlockId(state.artifact, claim.id);
                    return (
                      <article
                        className={`claim-card claim-${claim.status}${
                          linkedClaimId === claim.id ? " claim-linked" : ""
                        }`}
                        key={claim.id}
                      >
                        <div className="claim-heading">
                          <strong>{claim.text}</strong>
                          <span className="claim-heading-actions">
                            {draftBlockId === null ? null : (
                              <button
                                className="claim-locate"
                                type="button"
                                title={t`Show the draft line this claim comes from`}
                                onMouseEnter={() => setLinkedClaimId(claim.id)}
                                onMouseLeave={() => setLinkedClaimId(null)}
                                onFocus={() => setLinkedClaimId(claim.id)}
                                onBlur={() => setLinkedClaimId(null)}
                                onClick={() => {
                                  draftBlockShellRefs.current
                                    .get(draftBlockId)
                                    ?.scrollIntoView({ block: "center", behavior: "smooth" });
                                  // Opening the line moves the caret into it.
                                  setEditingBlockId(draftBlockId);
                                  draftBlockRefs.current.get(draftBlockId)?.focus();
                                }}
                              >
                                <LinkIcon />
                                <span className="sr-only">
                                  {t`Show the draft line for:`} {claim.text}
                                </span>
                              </button>
                            )}
                            <span className="status-tag">{claimSourceLabel(claim)}</span>
                          </span>
                        </div>
                        {claimSectionTitle(state.artifact, claim.id) === null ? null : (
                          <span className="claim-section-tag">
                            {claimSectionTitle(state.artifact, claim.id)}
                          </span>
                        )}
                        {claim.evidence.length === 0 ? (
                          <p className="warning-copy">{t`This claim is not linked to the candidate materials supplied to Redakloop.`}</p>
                        ) : (
                          claim.evidence.map((reference) => (
                            <div
                              className={`evidence-row evidence-${reference.status}`}
                              key={`${reference.sourcePath}-${reference.excerpt}`}
                            >
                              <span aria-hidden="true">↳</span>
                              <span>
                                <strong>{reference.sourcePath}</strong> · {reference.locator}
                                <br />
                                {reference.excerpt}
                              </span>
                              <span className="status-tag">{reference.status}</span>
                            </div>
                          ))
                        )}
                        {claim.moreEvidence === undefined ? null : (
                          <p className="field-hint">
                            {t`Also linked: ${countedNouns.excerpt(claim.moreEvidence)}`}
                          </p>
                        )}
                      </article>
                    );
                  })}
                </div>
              </DisplayFold>
            </section>
          </section>
          {afterReview}
        </div>

        <SidePanelHandle
          width={sidePanel.reportedWidth}
          viewportWidth={sidePanel.viewportWidth}
          onWidthChange={sidePanel.choose}
          onReset={sidePanel.reset}
        />
        {comparing ? null : (
          <SidePanelToggle
            collapsed={sidePanel.collapsed}
            controls={sidePanelId}
            onToggle={() => setSidePanelCollapsed(!sidePanel.collapsed)}
          />
        )}
        <aside className="side-column" id={sidePanelId}>
          {gateFirst && !stacked ? gate : null}
          {gateFirst ? <TakenOutList claims={takenOut} /> : null}
          {/* The panel scrolls above the footer, never under it: a growing footer shrinks this
              area instead of covering its tabs. */}
          <div className="side-scroll" hidden={comparing}>
            {/* Run progress sits here only while the run executes; afterwards its timeline is in
              Run details, and only a paused or interrupted run keeps its way back in. */}
            {runInProgress ? (
              <section
                className="panel progress-panel"
                aria-label={t`run progress`}
                ref={runPanelRef}
              >
                <div className="section-heading compact">
                  <div>
                    <PanelToggle
                      label={t`Run progress`}
                      collapsed={collapsedPanels.has("progress")}
                      controls="run-progress-events"
                      onToggle={() => togglePanel("progress")}
                    />
                    <h2>{stateLabel(state.state)}</h2>
                  </div>
                  {readOnly ? null : state.state === "paused" ? (
                    resumeButton
                  ) : state.execution.status === "running" ? (
                    <button
                      className="button button-quiet"
                      type="button"
                      disabled={pendingReviewAction !== null}
                      onClick={() => onAction({ type: "stop" })}
                    >
                      {pendingReviewAction?.action === "stop" ? t`Stopping…` : t`Stop review`}
                    </button>
                  ) : null}
                </div>
                {state.execution.step === null ? null : (
                  <p className="pending-action-status" role="status" aria-live="polite">
                    {executionLine(state.execution)}
                  </p>
                )}
                {readOnly ? null : renderAutopilotToggle()}
                <div id="run-progress-events" hidden={collapsedPanels.has("progress")}>
                  <RunTimeline events={state.events} describeState={stateLabel} />
                </div>
              </section>
            ) : readOnly ||
              (state.execution.status !== "interrupted" && state.state !== "paused") ? null : (
              <section
                className="panel run-recovery-panel"
                aria-label={t`run recovery`}
                ref={runPanelRef}
              >
                <div className="section-heading compact">
                  <h2>{stateLabel(state.state)}</h2>
                  {state.execution.status === "interrupted" ? (
                    <div className="approval-actions">
                      <button
                        className="button button-primary"
                        type="button"
                        disabled={pendingReviewAction !== null || !transmissionReady}
                        onClick={() => onAction({ type: "resume" })}
                      >{t`Resume interrupted review`}</button>
                      <button
                        className="button button-quiet"
                        type="button"
                        disabled={pendingReviewAction !== null}
                        onClick={() => onAction({ type: "stop" })}
                      >{t`Stop review`}</button>
                    </div>
                  ) : (
                    resumeButton
                  )}
                </div>
                {state.state !== "paused" || state.usageLimit == null ? null : (
                  <p className="pending-action-status" role="status">
                    {usageLimitText(state.usageLimit)}
                    {t`. Nothing is lost: Resume retries the`} {state.usageLimit.step}{" "}
                    {t`step where it stopped.`}
                  </p>
                )}
                {state.execution.status !== "interrupted" ? null : state.execution.failure !==
                  undefined ? (
                  <p className="pending-action-status setup-blocker" role="alert">
                    {t`The review could not continue:`} {state.execution.failure}{" "}
                    {t`Fix this, then resume the review, or stop it without losing history.`}
                  </p>
                ) : (
                  <p
                    className="pending-action-status"
                    role="status"
                  >{t`This review was interrupted when the previous app session ended. Resume it to continue from the durable step, or stop it without losing history.`}</p>
                )}
              </section>
            )}
            <RunTrustWarning independentReview={state.providerExposure.independentReview} />

            <ReviewWorkTabs
              next={
                calm && (endBox !== null || approvedAndClear)
                  ? null
                  : endBox === null || endBoxBlocker === null
                    ? nextStepLine(state, gateBlocker, approvalReadiness)
                    : reviewEndBoxText(endBox, false).title
              }
              onNext={
                !readOnly && nextStepOpensRunDetails(state, gateBlocker)
                  ? openRunDetails
                  : { findings: openFindings, "approval-gate": revealApprovalGate, none: null }[
                      nextStepTarget(gateBlocker) ?? "none"
                    ]
              }
              selected={workTab}
              onSelect={selectWorkTab}
              tabs={workTabs}
            />
            <section
              className="panel findings-panel"
              id="findings-panel"
              aria-label={t`critique findings`}
              tabIndex={-1}
              {...reviewWorkPanelProps("findings", workTab, tabbedWork)}
            >
              <div className="findings-queue-header">
                <div className="section-heading compact">
                  <div>
                    <h2>{t`Findings`}</h2>
                    <p className="finding-progress" role="status" aria-live="polite">
                      {findingProgressLine({
                        resolved: queueCounts.resolved,
                        total: queueFindings.length,
                        needsAction: queueCounts.needsAction,
                        runInProgress,
                        critiqued,
                      })}
                    </p>
                    {runInProgress && queueCounts.needsAction > 0 ? (
                      <p className="setup-note">{t`The review is still running, so nothing here needs you yet. It pauses when it needs your decisions.`}</p>
                    ) : null}
                  </div>
                  <span className="count-badge" hidden={calm}>
                    {!hasArtifact || (!critiqued && state.findings.length === 0)
                      ? t`Not evaluated`
                      : queueCounts.needsAction === 0
                        ? t`All resolved`
                        : t`${queueCounts.blocking} blocking · ${countedNouns.warning(queueCounts.warnings)}`}
                  </span>
                </div>
                <fieldset className="finding-filters" hidden={queueFilters.length === 0}>
                  <legend className="sr-only">{t`Finding filters`}</legend>
                  {queueFilters.map((filter) => {
                    const count = findingQueueFilterCount(queueCounts, filter.id);
                    const isSelected = findingFilter === filter.id;
                    return (
                      <button
                        className={`finding-filter${isSelected ? " finding-filter-selected" : ""}`}
                        type="button"
                        aria-pressed={isSelected}
                        aria-controls="finding-queue-list"
                        key={filter.id}
                        onClick={() => {
                          setFindingFilter(filter.id);
                          setExpandedFindingId(null);
                          setOverrideEditingFindingId(null);
                        }}
                      >
                        <span>{filter.label}</span>
                        <span className="finding-filter-count">{count}</span>
                      </button>
                    );
                  })}
                </fieldset>
              </div>
              <div id="findings-panel-body">
                {findingDecisionPending ? (
                  <p className="pending-action-status" role="status" aria-live="polite">
                    {t`Saving`}{" "}
                    {pendingBulkFindingCount === null
                      ? t`finding decision`
                      : t`${pendingBulkFindingCount} finding decisions`}
                    {t`… Elapsed`}{" "}
                    {formatElapsedDuration(pendingReviewAction.elapsedSeconds * 1_000)}
                    {t`. Keep this window open while`}
                    {pendingBulkFindingCount === null ? t` the decision is` : t` the decisions are`}{" "}
                    {t`saved.`}
                  </p>
                ) : null}
                {knownGapsLabel === null || onMarkKnownGaps === undefined ? null : (
                  <div className="finding-bulk-actions finding-known-gaps">
                    <button
                      className="button button-quiet"
                      type="button"
                      disabled={pendingReviewAction !== null}
                      onClick={() => onMarkKnownGaps(knownGapIds)}
                    >
                      {knownGapsLabel}
                    </button>
                    <p className="finding-bulk-note">{MARK_KNOWN_GAPS_NOTE()}</p>
                  </div>
                )}
                {bulkDecisionAvailable && (!calm || shownUnresolvedCount > 1) ? (
                  <fieldset className="finding-bulk-actions">
                    <legend>{t`Apply to all ${shownUnresolvedCount} shown`}</legend>
                    {directFindingDecisions.map((decision) => {
                      const targetIds = bulkDecisionTargetsForDecision(
                        state.findings,
                        bulkFindingDecisionTargets(queueFindings, findingFilter, decision),
                        decision,
                        decisionContext,
                      );
                      return (
                        <button
                          className="button button-quiet"
                          type="button"
                          key={decision}
                          disabled={pendingReviewAction !== null || targetIds.length === 0}
                          onClick={() => onBulkFindingDecision(targetIds, decision)}
                        >
                          {decisionLabels()[decision]} {t`all`}
                        </button>
                      );
                    })}
                    {bulkWordMatchNote === null ? null : (
                      <p className="finding-bulk-note">
                        {bulkWordMatchNote} {BULK_ACCEPT_SKIPS_WORD_MATCH_NOTE()}.
                      </p>
                    )}
                    {bulkBlockingNote === null ? null : (
                      <p className="finding-bulk-note">{bulkBlockingNote}</p>
                    )}
                  </fieldset>
                ) : null}
                <section
                  className="findings-queue-scroll"
                  id="finding-queue-list"
                  aria-label={t`Findings queue`}
                  tabIndex={-1}
                  ref={findingQueueRef}
                >
                  {filteredFindings.length === 0 && !(calm && queueFindings.length === 0) ? (
                    <p className="finding-empty-state" role="status">
                      {findingQueueEmptyMessage(findingFilter, queueCounts)}
                    </p>
                  ) : null}
                  {filteredFindings.map((finding) => {
                    const claim =
                      finding.claimId === undefined ? undefined : claimById.get(finding.claimId);
                    const accomplishmentLine = findingAccomplishmentLine(finding, claim?.text);
                    const findingPanelOpen = accomplishmentsFor === `finding:${finding.id}`;
                    const nextAccomplishmentFinding = !findingPanelOpen
                      ? undefined
                      : filteredFindings
                          .slice(filteredFindings.indexOf(finding) + 1)
                          .find(
                            (later) =>
                              findingAccomplishmentLine(
                                later,
                                later.claimId === undefined
                                  ? undefined
                                  : claimById.get(later.claimId)?.text,
                              ) !== null,
                          );
                    const findingBlockId =
                      finding.claimId === undefined
                        ? null
                        : claimBlockId(state.artifact, finding.claimId);
                    const isExpanded = expandedFindingId === finding.id;
                    const summaryId = findingDomId("finding-summary", finding.id);
                    const detailsId = findingDomId("finding-details", finding.id);
                    const isEditingOverride = isOverrideEditorVisible(
                      overrideEditingFindingId,
                      finding.id,
                    );
                    const rationale = overrideReasons[finding.id] ?? finding.rationale ?? "";
                    const saveOverride = () => {
                      const trimmedRationale = rationale.trim();
                      if (findingDecisionsLocked || trimmedRationale === "") return;
                      findingDecisionRequest.current = {
                        findingId: finding.id,
                        decision: "overridden",
                      };
                      onAction({
                        type: "finding-decision",
                        findingId: finding.id,
                        decision: "overridden",
                        rationale: trimmedRationale,
                      });
                      setOverrideEditingFindingId(null);
                    };

                    return (
                      <article
                        className={`finding-row finding-${finding.severity}${
                          isUnresolvedFinding(finding) ? "" : " finding-resolved"
                        }${activeFindingId === finding.id ? " finding-row-active" : ""}`}
                        key={finding.id}
                      >
                        <button
                          className="finding-summary"
                          type="button"
                          id={summaryId}
                          aria-expanded={isExpanded}
                          aria-controls={detailsId}
                          ref={(element) => {
                            if (element === null)
                              findingSummaryButtonRefs.current.delete(finding.id);
                            else findingSummaryButtonRefs.current.set(finding.id, element);
                          }}
                          onMouseEnter={() => {
                            setActiveFindingId(finding.id);
                            setLinkedClaimId(finding.claimId ?? null);
                          }}
                          onMouseLeave={() => {
                            setActiveFindingId((current) =>
                              current === finding.id ? null : current,
                            );
                            setLinkedClaimId(null);
                          }}
                          onFocus={() => {
                            setActiveFindingId(finding.id);
                            setLinkedClaimId(finding.claimId ?? null);
                          }}
                          onBlur={() => {
                            setActiveFindingId((current) =>
                              current === finding.id ? null : current,
                            );
                            setLinkedClaimId(null);
                          }}
                          onClick={() => {
                            setExpandedFindingId((current) =>
                              current === finding.id ? null : finding.id,
                            );
                            setOverrideEditingFindingId(null);
                          }}
                        >
                          <span className={`severity severity-${finding.severity}`}>
                            {finding.severity === "error" ? t`blocking` : t`warning`}
                          </span>
                          <span className="finding-summary-content">
                            <span className="finding-summary-message">{findingTitle(finding)}</span>
                          </span>
                          <span className="finding-summary-footer">
                            <span
                              className={`finding-summary-status resolution-${finding.decision}`}
                            >
                              {acceptedWithoutRevision(finding, decisionContext)
                                ? t`Accepted · no revision left`
                                : (waitingFindingStatus(finding) ??
                                  (finding.decision === "pending"
                                    ? decisionLabels().pending
                                    : recordedDecisionLabels()[finding.decision]))}
                              <span className="finding-summary-chevron" aria-hidden="true">
                                {isExpanded ? "⌃" : "⌄"}
                              </span>
                            </span>
                            {calm ? null : (
                              <span className="finding-summary-meta">
                                {finding.category} · {finding.code}
                              </span>
                            )}
                          </span>
                        </button>
                        {acceptedWithoutRevision(finding, decisionContext) ? (
                          <p className="finding-nudge">{ACCEPTED_WITHOUT_REVISION_NUDGE()}</p>
                        ) : null}
                        {isExpanded ? (
                          <section
                            className="finding-details"
                            id={detailsId}
                            aria-labelledby={summaryId}
                          >
                            {/* Hosts mark every finding critic-only, the server's own checks
                                included, so only a dispute says something (#3556). */}
                            {finding.agreement === "user-disputed" ? (
                              <p className="disagreement">{t`You disputed this finding`}</p>
                            ) : null}
                            {claim === undefined ? (
                              <p className="linked-claim">{t`No linked claim for this finding.`}</p>
                            ) : (
                              <p className="linked-claim">
                                {t`Linked claim:`} {claim.text}
                              </p>
                            )}
                            <FindingDecisionState
                              finding={finding}
                              context={decisionContext}
                              undecidedBlocking={otherUndecidedBlocking(queueFindings, finding.id)}
                              onRequestRevision={revisionReason === null ? requestRevision : null}
                            />
                            <fieldset className="finding-actions">
                              <legend className="sr-only">
                                {t`Decision for`} {finding.code}
                              </legend>
                              {directFindingDecisions.map((decision) => (
                                <FindingDecisionButton
                                  key={decision}
                                  decision={decision}
                                  label={decisionLabels()[decision]}
                                  recorded={finding.decision === decision}
                                  className="button button-quiet"
                                  recordedClassName="button button-selected"
                                  describedBy={
                                    decision === "accepted" &&
                                    acceptUnavailable(finding, decisionContext)
                                      ? `${findingAcceptGuardId(detailsId)} ${findingDecisionHintId(detailsId, decision)}`
                                      : findingDecisionHintId(detailsId, decision)
                                  }
                                  disabled={
                                    findingDecisionsLocked ||
                                    (decision === "accepted" &&
                                      acceptUnavailable(finding, decisionContext))
                                  }
                                  onChoose={() => decideFinding(finding.id, decision)}
                                />
                              ))}
                              <FindingDecisionButton
                                decision="overridden"
                                label={decisionLabels().overridden}
                                recorded={finding.decision === "overridden"}
                                className={`button ${isEditingOverride ? "button-selected" : "button-quiet"}`}
                                recordedClassName="button button-selected"
                                describedBy={findingDecisionHintId(detailsId, "overridden")}
                                disabled={findingDecisionsLocked}
                                onChoose={() => beginOverride(finding)}
                              />
                            </fieldset>
                            <FindingDecisionHint
                              finding={finding}
                              context={decisionContext}
                              baseId={detailsId}
                            />
                            {(accomplishments === undefined &&
                              onOpenAccomplishments === undefined) ||
                            accomplishmentLine === null ? null : (
                              <p className="finding-accomplishments">
                                <button
                                  className="button button-quiet"
                                  type="button"
                                  aria-expanded={
                                    accomplishments === undefined ? undefined : findingPanelOpen
                                  }
                                  onClick={() =>
                                    accomplishments === undefined
                                      ? onOpenAccomplishments?.(accomplishmentLine)
                                      : setAccomplishmentsFor(
                                          findingPanelOpen ? null : `finding:${finding.id}`,
                                        )
                                  }
                                >
                                  {findingBlockId === null
                                    ? t`See the accomplishments this finding names`
                                    : t`Not accurate? See the accomplishments behind this`}
                                </button>
                              </p>
                            )}
                            {accomplishments === undefined ||
                            accomplishmentLine === null ||
                            !findingPanelOpen ? null : (
                              <ReviewAccomplishmentsPanel
                                line={accomplishmentLine}
                                jobHeader={
                                  findingBlockId === null
                                    ? undefined
                                    : jobHeaderOf(state.artifact.sections, findingBlockId)
                                }
                                accomplishments={accomplishments}
                                onClose={() => setAccomplishmentsFor(null)}
                                {...(onOpenAccomplishments === undefined || findingBlockId === null
                                  ? {}
                                  : {
                                      onOpenProfile: () =>
                                        onOpenAccomplishments(accomplishmentLine),
                                    })}
                                {...(nextAccomplishmentFinding === undefined
                                  ? {}
                                  : {
                                      onNext: () => {
                                        setAccomplishmentsFor(
                                          `finding:${nextAccomplishmentFinding.id}`,
                                        );
                                        revealFindingInQueue(nextAccomplishmentFinding.id);
                                      },
                                    })}
                                {...(findingBlockId === null || !draftEditable
                                  ? {}
                                  : {
                                      onUseWording: (text: string) =>
                                        applyAccomplishmentWording(findingBlockId, text),
                                    })}
                                {...(findingBlockId !== null ||
                                !draftEditable ||
                                accomplishments.profileId === undefined
                                  ? {}
                                  : {
                                      onAddLine: addAccomplishmentLine,
                                      addedEntryIds,
                                      placesFor: (entry: LedgerEntryView, roleTitle: string) =>
                                        addedLinePlaces(
                                          state.artifact.sections,
                                          roleTitle,
                                          entry.action.value,
                                        ),
                                      similarLine: (entry: LedgerEntryView) =>
                                        similarDraftLine(
                                          state.artifact.sections,
                                          plainLedgerText(entry.action.value),
                                        ),
                                    })}
                              />
                            )}
                            {isEditingOverride ? (
                              <section
                                className="override-editor"
                                aria-label={t`Override ${finding.code}`}
                              >
                                <label className="rationale-input-label">
                                  <span>{t`Override rationale (required)`}</span>
                                  <input
                                    className="rationale-input"
                                    type="text"
                                    value={rationale}
                                    disabled={findingDecisionsLocked}
                                    ref={(element) => {
                                      if (element === null)
                                        overrideInputRefs.current.delete(finding.id);
                                      else overrideInputRefs.current.set(finding.id, element);
                                    }}
                                    onChange={(event) =>
                                      setOverrideReasons((current) => ({
                                        ...current,
                                        [finding.id]: event.target.value,
                                      }))
                                    }
                                    onKeyDown={submitOnEnter(saveOverride)}
                                    aria-label={t`Override rationale for ${finding.code}`}
                                  />
                                </label>
                                {rationale.trim() === "" && draftChangedByPerson(state.artifact) ? (
                                  <button
                                    className="button button-quiet override-suggestion"
                                    type="button"
                                    disabled={findingDecisionsLocked}
                                    onClick={() => {
                                      setOverrideReasons((current) => ({
                                        ...current,
                                        [finding.id]: SELF_CORRECTED_REASON(),
                                      }));
                                      overrideInputRefs.current.get(finding.id)?.focus();
                                    }}
                                  >
                                    {t`Use “${SELF_CORRECTED_REASON()}”`}
                                  </button>
                                ) : null}
                                <div className="override-editor-actions">
                                  <button
                                    className="button button-quiet"
                                    type="button"
                                    disabled={findingDecisionsLocked}
                                    onClick={() => {
                                      setOverrideEditingFindingId(null);
                                      setOverrideReasons((current) => {
                                        const next = { ...current };
                                        delete next[finding.id];
                                        return next;
                                      });
                                    }}
                                  >{t`Cancel`}</button>
                                  <button
                                    className="button button-primary"
                                    type="button"
                                    disabled={findingDecisionsLocked || rationale.trim() === ""}
                                    onClick={saveOverride}
                                  >{t`Save override`}</button>
                                </div>
                              </section>
                            ) : null}
                          </section>
                        ) : null}
                      </article>
                    );
                  })}
                </section>
                {onDownloadFindingsReport !== undefined && state.runId !== "pending" ? (
                  <FindingsReportDownload
                    runId={state.runId}
                    onDownload={onDownloadFindingsReport}
                  />
                ) : null}
                {/* The keys, written down but folded: one quiet line for most reviewers, the whole
                    list for those who triage from the keyboard. Touch screens have no keys to list. */}
                <details className="finding-hints">
                  <summary className="finding-hints-toggle">{t`Keyboard shortcuts`}</summary>
                  <div className="finding-hints-list">
                    <span className="finding-hint">
                      <kbd>J</kbd>
                      <kbd>K</kbd> {t`move`}
                    </span>
                    <span className="finding-hint">
                      <kbd>Enter</kbd> {t`open`}
                    </span>
                    {/* A run that takes no decisions answers none of these keys, so it lists none. */}
                    {findingDecisionsOpen ? (
                      <>
                        <span className="finding-hint">
                          <kbd>A</kbd> {t`accept`}
                        </span>
                        <span className="finding-hint">
                          <kbd>R</kbd> {t`reject`}
                        </span>
                        <span className="finding-hint">
                          <kbd>D</kbd> {t`defer`}
                        </span>
                        <span className="finding-hint">
                          <kbd>O</kbd> {t`override`}
                        </span>
                      </>
                    ) : null}
                    <span className="finding-hint">
                      <kbd>Esc</kbd> {t`close`}
                    </span>
                    <button
                      className="finding-hint finding-hint-command"
                      type="button"
                      aria-keyshortcuts="Control+K Meta+K"
                      title={t`Open the command palette`}
                      onClick={openPalette}
                    >
                      <kbd>Ctrl/⌘</kbd>
                      <kbd>K</kbd> {t`commands`}
                    </button>
                  </div>
                </details>
              </div>
            </section>

            {state.coverage === undefined || state.coverage === null ? null : (
              <RequirementCoveragePanel
                coverage={state.coverage}
                sections={state.artifact.sections}
                collapsed={!coverageCardsShown}
                onToggle={() => setCoverageCardsShown((shown) => !shown)}
                onLocateBlock={locateDraftBlock}
                tabPanel={reviewWorkPanelProps("coverage", workTab, true)}
              />
            )}
            {onReadJob === undefined ? null : (
              <JobDescriptionPanel
                readJob={onReadJob}
                {...(onSaveJobCopy === undefined ? {} : { saveCopy: onSaveJobCopy })}
                reloadKey={`${state.workspaceId}:${state.runId}`}
                tabPanel={reviewWorkPanelProps("job", workTab, true)}
              />
            )}
          </div>

          {state.profileSuggestions === undefined || state.profileSuggestions === null ? null : (
            <ReviewProfileSuggestionsPrompt
              pending={state.profileSuggestions.pending}
              onOpenProfile={onOpenProfile}
            />
          )}

          {gateFirst ? null : <TakenOutList claims={takenOut} />}

          {gateFirst ? null : gate}
          {exportPreview}
        </aside>
      </main>
    </div>
  );
}
