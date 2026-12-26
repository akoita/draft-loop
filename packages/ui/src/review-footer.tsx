import { plural, t } from "@lingui/core/macro";
/**
 * The review's footer: the approval gate in one place, always at the window's bottom edge.
 *
 * The footer states what blocks approval in one line above the buttons, so a refused approval
 * explains itself where the reviewer clicked. While a round runs, or a run waits to be resumed,
 * the round's progress with Stop or Resume takes the place of the buttons, so the round a
 * Request revision started reports where it was requested. An override of the final CV checks opens an inline
 * reason field, and the checklist and the longer explanation sit under a compact "Details"
 * disclosure that scrolls on its own and never pushes the buttons off screen.
 */

import {
  type JSX,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { approvalBlockerId } from "./approval-gate-focus.js";
import {
  type ApprovalReadiness,
  type ApprovalReadinessBlocker,
  formatApprovalReadinessBlocker,
} from "./approval-readiness.js";
import {
  ApprovalSetAsideConfirm,
  type ApprovalSetAsideConfirmation,
  ApprovalSetAsideSummary,
  approvalSetAsideFormId,
} from "./approval-set-aside.js";
import type { ApprovalSetAside } from "./approval-set-aside-model.js";
import { countedNouns } from "./counted-nouns.js";
import { relevanceScope } from "./coverage-kinds.js";
import { DisplayFold } from "./display-fold.js";
import { useDisplayPreference } from "./display-preference.js";
import { formatElapsedDuration } from "./elapsed-duration.js";
import {
  type ExportTemplate,
  exportTemplateDescriptions,
  exportTemplateLabels,
  exportTemplates,
} from "./export-template.js";
import { ExportTemplatePreview } from "./export-template-picker.js";
import { extraRoundLabel, extraRoundNote } from "./extra-round.js";
import { ACCEPT_UNAVAILABLE_NOTE } from "./finding-decision-help.js";
import { type FooterRunningRound, FooterRunningRoundStrip } from "./footer-running-round.js";
import {
  type ExportFormat,
  type ExtraRoundOfferView,
  exportFormatLabels,
  exportFormats,
  type ReviewScreenState,
  reviewFindingSummary,
  roundLimitRecoveryRequired,
} from "./model.js";
import {
  formatReadinessBlockerGroup,
  groupReadinessBlockers,
  type ReadinessBlockerGroup,
} from "./readiness-blocker-groups.js";
import {
  hostRetrying,
  inProgressStatus,
  reviewInProgress,
  uncritiquedStatus,
} from "./review-run-status.js";
import {
  maximumRevisionDirectionLength,
  revisionDirectionsUnavailableNote,
} from "./revision-direction.js";
import type { SendVerdict } from "./send-verdict.js";
import { redakloopDecides, takesSimplePath } from "./simple-path.js";
import { CONSENSUS_READY_REASON, plainStopReason } from "./stop-reason.js";
import { submitOnEnter } from "./submit-on-enter.js";

export type FooterBlockerKind =
  | "ready"
  | "findings"
  | "final-checks"
  | "edited-checks"
  | "approved"
  | "exported"
  | "no-artifact"
  | "waiting";

export interface FooterBlocker {
  readonly kind: FooterBlockerKind;
  /** One plain line naming what stands between the reviewer and approval. */
  readonly text: string;
  readonly tone: "safe" | "warning" | "neutral";
}

export const NO_REVISION_LEFT = () => t`No revision left`;

/** The export line for an exported run whose recorded export file is no longer readable. */
export const MISSING_EXPORT_LABEL = () =>
  t`The previous export can't be found. Export again to save a new copy.`;

function percent(value: number): string {
  return `${(value * 100).toFixed(0)}%`;
}

/**
 * A final-check blocker short enough for the footer line, e.g. "relevance 22% (80% needed)". With
 * `scope`, relevance says what it is scored on: "relevance 0% over 9 requirements, not the 4
 * responsibilities (80% needed)".
 */
export function compactReadinessBlocker(
  blocker: ApprovalReadinessBlocker,
  scope: string | null = null,
): string {
  if (
    blocker.code === "unmet-rubric-threshold" &&
    blocker.dimension !== undefined &&
    blocker.score !== undefined &&
    blocker.threshold !== undefined
  ) {
    const scored = blocker.dimension === "relevance" && scope !== null ? ` ${scope}` : "";
    return `${blocker.dimension} ${percent(blocker.score)}${scored} (${percent(blocker.threshold)} needed)`;
  }
  const label = formatApprovalReadinessBlocker(blocker);
  return `${label[0]?.toLowerCase() ?? ""}${label.slice(1)}`;
}

/** Every blocker for the footer line, identical ones counted once with the check they name. */
export function compactReadinessBlockers(
  blockers: readonly ApprovalReadinessBlocker[],
  scope: string | null = null,
): string[] {
  return groupReadinessBlockers(blockers).map((group) =>
    compactReadinessBlockerGroup(group, scope),
  );
}

/** One group for the footer line: "6 validation checks failed: …" or a single compact blocker. */
export function compactReadinessBlockerGroup(
  group: ReadinessBlockerGroup,
  scope: string | null = null,
): string {
  if (group.count === 1) return compactReadinessBlocker(group.blocker, scope);
  const label = formatReadinessBlockerGroup(group);
  return `${label[0]?.toLowerCase() ?? ""}${label.slice(1)}`;
}

/**
 * The footer's one-line blocker for the current draft. It reads the same decisions the gate
 * enforces: the draft, the run's progress, blocking findings, the final CV checks, and the send
 * verdict for a draft that can be approved. `edited` says the candidate changed the draft: the
 * final CV checks then describe the reviewed version, before the edits, and run again at approval.
 */
export function footerBlocker(
  state: ReviewScreenState,
  readiness: ApprovalReadiness | null,
  verdict: SendVerdict | null,
  edited = false,
): FooterBlocker {
  if (state.artifact.version <= 0) {
    return {
      kind: "no-artifact",
      text:
        state.state === "budget-exhausted"
          ? t`No draft, so there is nothing to approve`
          : t`No draft yet: approval opens once the author produces a valid draft`,
      tone: "neutral",
    };
  }
  if (state.exportPath !== null) {
    return { kind: "exported", text: t`Exported to ${state.exportPath}`, tone: "safe" };
  }
  // A moved or deleted export file, or a workspace opened on another machine.
  if (state.state === "exported") {
    return {
      kind: "exported",
      text: t`Exported · the previous export can't be found`,
      tone: "warning",
    };
  }
  if (state.approval === "approved") {
    return {
      kind: "approved",
      text:
        readiness?.overridden === true
          ? t`Approved past the final CV checks with a recorded reason · ready to export`
          : t`Approved · ready to export`,
      tone: "safe",
    };
  }
  if (roundLimitRecoveryRequired(state)) {
    return {
      kind: "waiting",
      text: t`Round limit recovery required: return to reviewed Round ${state.round - 1}`,
      tone: "warning",
    };
  }
  if (reviewInProgress(state) || hostRetrying(state)) {
    return { kind: "waiting", text: inProgressStatus(state).label, tone: "neutral" };
  }
  if (!state.reviewComplete) {
    return {
      kind: "waiting",
      text: `${uncritiquedStatus(state).label}: approval needs a finished critique`,
      tone: "warning",
    };
  }
  const revisionLeft = state.round < state.providerTransmissionPreflight.budget.maxRounds;
  const noRevision = revisionLeft ? "" : ` · ${NO_REVISION_LEFT()}`;
  const { blocking } = reviewFindingSummary(state);
  if (blocking.length > 0) {
    const accepted = blocking.filter((finding) => finding.decision === "accepted").length;
    const text =
      revisionLeft && accepted === blocking.length
        ? plural(accepted, {
            one: "# accepted blocking finding needs a revision",
            other: "# accepted blocking findings need a revision",
          })
        : plural(revisionLeft ? blocking.length - accepted : blocking.length, {
            one: "# blocking finding needs a decision",
            other: "# blocking findings need a decision",
          });
    // The run paused because the same finding came back; say so until the reviewer decides it.
    const undecided = blocking.some((finding) => finding.decision === "pending");
    if (undecided && state.evaluation.stopReason === "persisting-findings") {
      return {
        kind: "findings",
        text: plainStopReason("persisting-findings", null, revisionLeft) ?? text,
        tone: "warning",
      };
    }
    return {
      kind: "findings",
      text: revisionLeft ? text : `${text} · ${ACCEPT_UNAVAILABLE_NOTE()}`,
      tone: "warning",
    };
  }
  // The checks read the reviewed version; the edits make a new one, checked again at approval
  // (#1902), so a filled-in header no longer reads as "still shows placeholders" (#1939).
  if (readiness?.applicationReady === false && edited) {
    return {
      kind: "edited-checks",
      text: t`Approving checks your edits again · before them: ${compactReadinessBlockers(
        readiness.blockers,
        relevanceScope(state.coverage),
      ).join("; ")}${noRevision}`,
      tone: "warning",
    };
  }
  if (readiness?.applicationReady === false) {
    return {
      kind: "final-checks",
      text: t`Not ready: ${compactReadinessBlockers(
        readiness.blockers,
        relevanceScope(state.coverage),
      ).join("; ")}${noRevision}`,
      tone: "warning",
    };
  }
  if (state.state === "provider-error") {
    return { kind: "waiting", text: t`Provider recovery remains before approval`, tone: "warning" };
  }
  if (verdict === null || verdict.ready) {
    const agreed = state.evaluation.stopReason === "consensus-ready";
    return {
      kind: "ready",
      text: `${agreed ? CONSENSUS_READY_REASON() : t`Ready to send`}${noRevision}`,
      tone: "safe",
    };
  }
  return {
    kind: "ready",
    text: `${verdict.headline}: ${verdict.reasons.join("; ")}${noRevision}`,
    tone: "warning",
  };
}

/**
 * Why this run can take no further revision, for the footer to show in place of the directions
 * field, or null while one is possible or only briefly blocked (a pending action, a critique
 * still running, an unacknowledged transmission).
 */
export function revisionUnavailableReason(
  state: Pick<
    ReviewScreenState,
    "state" | "approval" | "round" | "reviewComplete" | "revisionBlocked"
  >,
  maximumRounds: number,
): string | null {
  if (state.approval === "approved" || state.state === "approved" || state.state === "exported") {
    return t`The draft is approved, so this run takes no more revisions.`;
  }
  if (state.state === "stopped" || state.state === "budget-exhausted") {
    return t`This review has ended. Start a new review from Run details to revise again.`;
  }
  if (state.reviewComplete && state.round >= maximumRounds) {
    return t`${NO_REVISION_LEFT()}: this run has used all ${maximumRounds} rounds.`;
  }
  // A spent time or cost limit closes revision too (#3699); the person keeps or approves instead.
  if (state.reviewComplete && state.revisionBlocked === "time") {
    return t`${NO_REVISION_LEFT()}: this review used up its time limit. Keep the flagged points as they are and approve, or start a new review.`;
  }
  if (state.reviewComplete && state.revisionBlocked === "cost") {
    return t`${NO_REVISION_LEFT()}: this review's budget cannot pay for another revision and its check. Keep the flagged points as they are and approve, or start a new review.`;
  }
  return null;
}

export interface GateCondition {
  readonly id: string;
  readonly label: string;
  readonly met: boolean;
}

export const approvalOverrideFormId = "approval-override-form";
export const approvalDetailsId = "approval-details";

/**
 * Whether the docked footer starts folded to its one-line status. An exported run needs nothing
 * more from the reviewer and open findings are decided above it, so on a phone the draft keeps the
 * screen; every other stage opens.
 */
export function footerStartsCollapsed(kind: FooterBlockerKind): boolean {
  return kind === "exported" || kind === "findings";
}

/**
 * The docked footer's folded state: it follows the stage, folding once a run is exported and
 * opening when the stage changes again, and it opens to show an error. The toggle overrides it
 * until the next change.
 */
function useFooterCollapsed(
  kind: FooterBlockerKind,
  errorMessage: string | null,
): [boolean, (collapsed: boolean) => void] {
  const [collapsed, setCollapsed] = useState(() => footerStartsCollapsed(kind));
  const shownKind = useRef(kind);
  useEffect(() => {
    if (shownKind.current === kind) return;
    shownKind.current = kind;
    setCollapsed(footerStartsCollapsed(kind));
  }, [kind]);
  useEffect(() => {
    if (errorMessage !== null) setCollapsed(false);
  }, [errorMessage]);
  return [collapsed, setCollapsed];
}

export interface ReviewFooterProps {
  /** True when the footer leads a stacked page in place, as an approved CV's download does. */
  readonly inline?: boolean;
  readonly blocker: FooterBlocker;
  readonly readOnly: boolean;
  /** The running, paused or interrupted round shown in place of the buttons, or null. */
  readonly runningRound?: FooterRunningRound | null;
  /** An approval or export error to show above the buttons, or null. */
  readonly errorMessage: string | null;
  /** "Artifact … · Export … · Validation …" for the Details disclosure. */
  readonly statusLine: string;
  /** The longer explanation of the gate's state, shown under Details. */
  readonly detail: ReactNode;
  readonly conditions: readonly GateCondition[];
  readonly editNote: string | null;
  readonly detailsOpen: boolean;
  readonly onDetailsOpenChange: (open: boolean) => void;
  /** The round-limit repair, when the run opened a round past its limit. */
  readonly recovery: {
    readonly round: number;
    readonly disabled: boolean;
    readonly onRecover: () => void;
  } | null;
  readonly approve: { readonly disabled: boolean; readonly onApprove: () => void };
  /** Approving past failing final CV checks with a recorded reason, when that is possible. */
  readonly override: {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly reason: string;
    readonly onReasonChange: (reason: string) => void;
    readonly disabled: boolean;
    /** True while the approval it sent runs, so the button says so. */
    readonly pending?: boolean;
    readonly onSubmit: (reason: string) => void;
  } | null;
  /** The check before approving a draft that is not ready with "left out" findings set aside. */
  readonly setAside?: ApprovalSetAsideConfirmation | null;
  readonly revision: {
    readonly disabled: boolean;
    readonly onRequest: () => void;
    /** One more round on offer past the run's limits, with its price; null for a usual revision. */
    readonly extraRound?: ExtraRoundOfferView | null;
    /** The candidate's directions for the author, typed beside the button; sent with the request. */
    readonly direction: string;
    readonly onDirectionChange: (direction: string) => void;
    /** The run's author prompt cannot take directions: the field is disabled with a note. */
    readonly directionsUnavailable?: boolean;
    /**
     * Why this run cannot take another revision for now, e.g. because the draft is approved. The
     * directions field is then left out and the reason shown beside the disabled button; null
     * while a revision is possible or only briefly blocked.
     */
    readonly unavailableReason?: string | null;
  };
  readonly exportAction: {
    readonly disabled: boolean;
    readonly pathLabel: string;
    /** The run is already exported, so the button offers to export again. */
    readonly again: boolean;
    /** Elapsed seconds while an export is pending, or null. */
    readonly pendingSeconds: number | null;
    /** The format the next export is saved in. */
    readonly format: ExportFormat;
    readonly onFormatChange: (format: ExportFormat) => void;
    /** The rendering template the next export is drawn with. */
    readonly template: ExportTemplate;
    readonly onTemplateChange: (template: ExportTemplate) => void;
    /** An estimated-length warning from the export just made, or null. */
    readonly note: string | null;
    /** The browser downloads the export instead of a Save As dialog writing it (hosted). */
    readonly downloads?: boolean;
    readonly onExport: () => void;
    /** Opens the preview of the file Export would save; absent when the host cannot preview. */
    readonly onPreview?: () => void;
  };
}

/** CSS variable holding the footer's rendered height, for the room the page keeps below it. */
export const gateBarHeightVariable = "--gate-bar-height";

/**
 * Publish the footer's height on the document root while it is mounted. In the stacked layout
 * the footer is fixed to the window's bottom edge, and the page keeps this much room under its
 * last content so nothing stays hidden behind the bar.
 */
type ApprovalOverride = NonNullable<ReviewFooterProps["override"]>;

/** The reason field for approving past failing final CV checks; Enter approves like the button. */
export function ApprovalOverrideEditor({
  override,
  setAside = null,
}: {
  readonly override: ApprovalOverride;
  readonly setAside?: ApprovalSetAside | null;
}) {
  const submit = () => {
    const reason = override.reason.trim();
    if (override.disabled || reason === "") return;
    override.onSubmit(reason);
  };
  return (
    <section
      className="override-editor footer-override"
      id={approvalOverrideFormId}
      aria-label={t`Approve past final CV checks`}
    >
      {setAside === null ? null : <ApprovalSetAsideSummary summary={setAside} />}
      <label className="rationale-input-label">
        <span>{t`Reason for approving anyway (required)`}</span>
        <input
          className="rationale-input"
          type="text"
          maxLength={500}
          value={override.reason}
          disabled={override.disabled}
          onChange={(event) => override.onReasonChange(event.target.value)}
          onKeyDown={submitOnEnter(submit)}
          aria-label={t`Reason for approving past final CV checks`}
        />
      </label>
      <div className="override-editor-actions">
        <button
          className="button button-quiet"
          type="button"
          onClick={() => override.onOpenChange(false)}
        >{t`Cancel`}</button>
        <button
          className="button button-primary"
          type="button"
          disabled={override.disabled || override.reason.trim() === ""}
          onClick={submit}
        >
          {override.pending === true ? t`Approving…` : t`Approve with override`}
        </button>
      </div>
    </section>
  );
}

function usePublishedHeight(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = ref.current;
    if (element === null || typeof ResizeObserver === "undefined") return undefined;
    const root = document.documentElement;
    const publish = () => {
      root.style.setProperty(
        gateBarHeightVariable,
        `${Math.ceil(element.getBoundingClientRect().height)}px`,
      );
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty(gateBarHeightVariable);
    };
  }, [ref]);
}

/**
 * The footer at the foot of the review's side panel: below the panel's scroll area in the two-column desk,
 * and fixed to the window's bottom edge in the stacked layout.
 */
export function ReviewFooter({
  inline = false,
  blocker,
  readOnly,
  runningRound = null,
  errorMessage,
  statusLine,
  detail,
  conditions,
  editNote,
  detailsOpen,
  onDetailsOpenChange,
  recovery,
  approve,
  override,
  setAside = null,
  revision,
  exportAction,
}: ReviewFooterProps): JSX.Element {
  const exportPending = exportAction.pendingSeconds !== null;
  // On the simple path Approve also downloads the Modern PDF (#3603).
  const { mode } = useDisplayPreference().preference;
  const downloadsOnApprove = redakloopDecides(mode, "export-format");
  const formatLabel = exportFormatLabels[exportAction.format];
  // One stage at a time: deciding shows Approve and Request revision with export as one line;
  // once approved, export takes the footer and the decision controls go away.
  const exportStage = blocker.kind === "approved" || blocker.kind === "exported";
  // The export line under the button, unless the status line above already says it.
  const exportPathNote =
    exportAction.pathLabel === "Available now" || blocker.text.includes(exportAction.pathLabel)
      ? null
      : exportAction.pathLabel;
  const barRef = useRef<HTMLElement>(null);
  usePublishedHeight(barRef);
  const [collapsed, setCollapsed] = useFooterCollapsed(blocker.kind, errorMessage);
  const bodyId = useId();
  const errorBanner =
    errorMessage === null ? null : (
      <div className="error-banner approval-action-error" role="alert">
        <p>{errorMessage}</p>
      </div>
    );
  return (
    <section
      className={`gate-action-bar${inline ? " gate-action-bar-inline" : ""}`}
      aria-label={t`approval and export`}
      ref={barRef}
      data-collapsed={collapsed && !inline ? "" : undefined}
    >
      {exportStage && exportAction.downloads === true ? (
        <h2 className="gate-download-title">{t`Download your CV`}</h2>
      ) : null}
      {/* Docked on a narrow screen, the toggle folds the footer to this one line so the draft
          above keeps the screen; the two-column desk hides the toggle and ignores the fold. */}
      <div className="gate-bar-head">
        <p
          id={approvalBlockerId}
          className={`gate-blocker gate-blocker-${blocker.tone}`}
          tabIndex={-1}
          role="status"
          // While a round runs, its strip says what runs; the page's status already says the
          // rest. Folded, the strip is out of view, so the line stays.
          hidden={!collapsed && !readOnly && runningRound != null && runningRound.activity !== null}
        >
          {blocker.text}
        </p>
        <button
          className="gate-bar-toggle"
          type="button"
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          aria-label={
            collapsed ? t`Show approval and export controls` : t`Hide approval and export controls`
          }
          title={collapsed ? t`Show controls` : t`Hide controls`}
          onClick={() => setCollapsed(!collapsed)}
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" focusable="false">
            <path
              d="M4 10l4-4 4 4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
      <div className="gate-bar-body" id={bodyId}>
        {recovery === null ? null : (
          <div className="round-limit-recovery-action">
            <button
              className="button button-primary"
              type="button"
              disabled={readOnly || recovery.disabled}
              onClick={recovery.onRecover}
            >
              {t`Return to reviewed Round`} {recovery.round}
            </button>
          </div>
        )}
        {readOnly || runningRound === null ? null : (
          <>
            {errorBanner}
            <FooterRunningRoundStrip round={runningRound} />
          </>
        )}
        <fieldset
          className="gate-actions"
          aria-label={t`approval actions`}
          hidden={readOnly || runningRound !== null}
        >
          {runningRound === null ? errorBanner : null}
          {exportStage ? null : (
            <>
              <div className="approval-actions">
                <button
                  className="button button-primary"
                  type="button"
                  aria-keyshortcuts="Alt+A"
                  title={t`Approve artifact (Alt+A)`}
                  disabled={approve.disabled}
                  onClick={approve.onApprove}
                  {...(setAside === null
                    ? {}
                    : { "aria-expanded": setAside.open, "aria-controls": approvalSetAsideFormId })}
                >
                  {downloadsOnApprove ? t`Approve and download PDF` : t`Approve artifact`}
                  <kbd>Alt+A</kbd>
                </button>
                {override === null ? null : (
                  <button
                    className="button button-outline"
                    type="button"
                    aria-expanded={override.open}
                    aria-controls={approvalOverrideFormId}
                    disabled={override.disabled}
                    onClick={() => override.onOpenChange(!override.open)}
                  >{t`Approve with override…`}</button>
                )}
              </div>
              {override === null || !override.open ? null : (
                <ApprovalOverrideEditor override={override} setAside={setAside?.summary ?? null} />
              )}
              {setAside === null || !setAside.open || approve.disabled ? null : (
                <ApprovalSetAsideConfirm confirmation={setAside} />
              )}
              <DisplayFold className="revision-request">
                <summary>{t`Ask for another version`}</summary>
                {revision.unavailableReason == null ? (
                  <label className="revision-direction">
                    <span>{t`Directions for the author (optional)`}</span>
                    <textarea
                      className="revision-direction-input"
                      rows={2}
                      maxLength={maximumRevisionDirectionLength}
                      value={revision.direction}
                      disabled={revision.disabled || revision.directionsUnavailable === true}
                      placeholder={t`e.g. lead with tokenisation; drop certification dates`}
                      onChange={(event) => revision.onDirectionChange(event.target.value)}
                    />
                  </label>
                ) : null}
                {revision.unavailableReason == null && revision.extraRound != null ? (
                  <p className="revision-direction-note">{extraRoundNote(revision.extraRound)}</p>
                ) : null}
                <div className="revision-request-row">
                  <span className="revision-direction-note">
                    {revision.unavailableReason != null
                      ? revision.unavailableReason
                      : revision.directionsUnavailable === true
                        ? revisionDirectionsUnavailableNote
                        : t`Steers selection and framing for the next round. It is not evidence: the author still uses only your approved sources.${
                            revision.direction.length === 0
                              ? ""
                              : ` ${revision.direction.length}/${maximumRevisionDirectionLength}`
                          }`}
                  </span>
                  <button
                    className="button button-quiet"
                    type="button"
                    {...(revision.extraRound == null
                      ? { "aria-keyshortcuts": "Alt+R", title: t`Request revision (Alt+R)` }
                      : {})}
                    disabled={revision.disabled}
                    onClick={revision.onRequest}
                  >
                    {revision.extraRound == null
                      ? t`Request revision`
                      : extraRoundLabel(revision.extraRound)}
                    {revision.extraRound == null ? <kbd>Alt+R</kbd> : null}
                  </button>
                </div>
              </DisplayFold>
            </>
          )}
          {exportStage ? (
            <>
              <fieldset className="export-templates" disabled={exportAction.disabled}>
                <legend>{t`Template`}</legend>
                {exportTemplates.map((template) => (
                  <label className="export-template-option" key={template}>
                    <input
                      type="radio"
                      name="export-template"
                      value={template}
                      checked={exportAction.template === template}
                      onChange={() => exportAction.onTemplateChange(template)}
                    />
                    <ExportTemplatePreview template={template} />
                    <span className="export-template-text">
                      <strong>{exportTemplateLabels()[template]}</strong>
                      <span>{exportTemplateDescriptions()[template]}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <p className="export-template-about">
                {exportTemplateDescriptions()[exportAction.template]}
              </p>
              <fieldset className="export-format" disabled={exportAction.disabled}>
                <legend className="sr-only">{t`Export format`}</legend>
                {exportFormats.map((format) => (
                  <label className="export-format-option" key={format}>
                    <input
                      type="radio"
                      name="export-format"
                      value={format}
                      checked={exportAction.format === format}
                      onChange={() => exportAction.onFormatChange(format)}
                    />
                    {exportFormatLabels[format]}
                  </label>
                ))}
              </fieldset>
              <div className="export-action">
                {exportAction.onPreview === undefined ? null : (
                  <button
                    className="button button-outline"
                    type="button"
                    aria-keyshortcuts="Alt+P"
                    title={t`Preview the ${exportFormatLabels[exportAction.format]} file before exporting (Alt+P)`}
                    disabled={exportAction.disabled}
                    onClick={exportAction.onPreview}
                  >
                    {t`Preview`}
                    <kbd>Alt+P</kbd>
                  </button>
                )}
                <button
                  className="button button-primary"
                  type="button"
                  aria-keyshortcuts="Alt+E"
                  title={
                    exportAction.again
                      ? t`Export as ${exportFormatLabels[exportAction.format]} again (Alt+E)`
                      : t`Export as ${exportFormatLabels[exportAction.format]} (Alt+E)`
                  }
                  disabled={exportAction.disabled}
                  onClick={exportAction.onExport}
                >
                  {exportPending ? (
                    t`Exporting ${exportFormatLabels[exportAction.format]}…`
                  ) : (
                    <>
                      {exportAction.downloads === true
                        ? t`Download ${formatLabel}`
                        : exportAction.again
                          ? t`Export again…`
                          : t`Export…`}
                      <kbd>Alt+E</kbd>
                    </>
                  )}
                </button>
              </div>
              {exportPathNote === null ? null : (
                <p className="export-path" aria-live="polite">
                  {exportPathNote}
                </p>
              )}
              {exportAction.note === null ? null : (
                <p className="export-note" role="status">
                  {exportAction.note}
                </p>
              )}
              {exportAction.pendingSeconds === null ? null : (
                <p className="pending-action-status" role="status" aria-live="polite">
                  {t`Exporting`} {exportFormatLabels[exportAction.format]}
                  {t`… Elapsed`} {formatElapsedDuration(exportAction.pendingSeconds * 1_000)}.{" "}
                  {exportAction.downloads === true
                    ? t`The file downloads when it is ready.`
                    : t`Choose a destination in the Save As dialog; the approved artifact will be written after you confirm.`}
                </p>
              )}
            </>
          ) : takesSimplePath(mode) ? null : (
            <p className="export-later">
              <strong>{exportAction.downloads === true ? t`Export` : t`Export locally`}</strong>
              <span>{exportAction.pathLabel}</span>
            </p>
          )}
        </fieldset>
        <details
          className="gate-details"
          id={approvalDetailsId}
          open={detailsOpen}
          onToggle={(event) => {
            const open = event.currentTarget.open;
            if (open !== detailsOpen) onDetailsOpenChange(open);
          }}
        >
          <summary>{t`Details`}</summary>
          <div className="gate-details-body">
            <p className="subtle approval-status">{statusLine}</p>
            {detail}
            <ul className="gate-checklist">
              {conditions.map((condition) => (
                <li
                  className={`gate-item ${condition.met ? "gate-met" : "gate-blocked"}`}
                  key={condition.id}
                >
                  <span className="gate-mark" aria-hidden="true">
                    {condition.met ? "✓" : "!"}
                  </span>
                  <span>
                    {condition.label}
                    <span className="sr-only">{condition.met ? t` — met` : t` — not met`}</span>
                  </span>
                </li>
              ))}
            </ul>
            {editNote === null ? null : <p className="gate-edit-note">{editNote}</p>}
          </div>
        </details>
      </div>
    </section>
  );
}
