import { t } from "@lingui/core/macro";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  type OpportunityCancelResult,
  type OpportunityCreateInput,
  type OpportunityEditInput,
  type OpportunityIssueResult,
  type OpportunityLatestResult,
  type OpportunityRecordResult,
  opportunityExtractionCancelledMessage,
} from "./bridge.js";
import { countedNouns } from "./counted-nouns.js";
import { useOpenJobReplacement } from "./job-replacement.js";
import { modelDisplayName, providerDisplayName } from "./model-profile-presentation.js";
import { OpportunityBriefReviewAction } from "./opportunity-brief-review.js";
import type { BriefOperations } from "./opportunity-brief-review-model.js";
import {
  limitedExtractionNote,
  noRequirementsFoundNote,
  noRequirementsFoundTitle,
  pendingExtractionNote,
} from "./start-requirements-model.js";

/** The host connection that lets setup card 01 extract requirements from the workspace's job text. */
export interface JobRequirementsExtractionBinding {
  readonly workspaceId: string;
  /** Absent when the host cannot create opportunity briefs; the action is then hidden. */
  readonly createOpportunity?: (
    input: Omit<OpportunityCreateInput, "workspaceId">,
  ) => Promise<OpportunityRecordResult>;
  /** Aborts the in-flight extraction; absent when the host cannot, which hides the Cancel button. */
  readonly cancelOpportunityExtraction?: () => Promise<OpportunityCancelResult>;
  /** Read, edit and review the brief; absent when the host cannot, which hides the review dialog. */
  readonly getOpportunity?: (briefId: string, version?: number) => Promise<OpportunityRecordResult>;
  readonly editOpportunity?: (
    input: Omit<OpportunityEditInput, "workspaceId">,
  ) => Promise<OpportunityRecordResult>;
  readonly reviewOpportunity?: (
    briefId: string,
    expectedVersion: number,
  ) => Promise<OpportunityRecordResult>;
  /** The workspace's latest brief (draft or reviewed); absent when the host cannot report it. */
  readonly getLatestOpportunity?: () => Promise<OpportunityLatestResult>;
  /** Called after the brief was saved or reviewed, so the workspace can reload its setup state. */
  readonly onBriefChanged?: () => void;
  /** The configured writing model: the one that would receive the job description. */
  readonly writingModel: { readonly company: string; readonly model: string };
  /** The job is an approved web address: extraction fetches the page before sending its text. */
  readonly jobFromUrl?: boolean;
  /** A demo workspace extracts with local fixtures, so nothing is sent to a provider. */
  readonly fixtureMode?: boolean;
  readonly disabled: boolean;
}

/** The brief operations the review dialog needs, or `undefined` when the host lacks any. */
export function briefOperationsOf(
  binding: Pick<
    JobRequirementsExtractionBinding,
    "getOpportunity" | "editOpportunity" | "reviewOpportunity"
  >,
): BriefOperations | undefined {
  const { getOpportunity, editOpportunity, reviewOpportunity } = binding;
  if (getOpportunity === undefined || editOpportunity === undefined) return undefined;
  if (reviewOpportunity === undefined) return undefined;
  return { getOpportunity, editOpportunity, reviewOpportunity };
}

const jobDescriptionSourceId = "workspace-job-description";
const failureFallback = () => t`Requirements could not be extracted. Nothing was saved.`;

export interface JobRequirementsSummary {
  readonly briefId: string;
  readonly version: number;
  readonly status: OpportunityRecordResult["status"];
  readonly requirementCount: number;
  readonly responsibilityCount: number;
  readonly issues: readonly OpportunityIssueResult[];
}

/** Content-free counts of an extracted brief; the requirement text itself stays out of this card. */
export function summarizeJobRequirements(record: OpportunityRecordResult): JobRequirementsSummary {
  return {
    briefId: record.briefId,
    version: record.version,
    status: record.status,
    requirementCount: record.requirements.length,
    responsibilityCount: record.responsibilities.length,
    issues: record.issues.filter((issue) => issue.status === "open"),
  };
}

function issueLabel(issue: OpportunityIssueResult): string {
  return issue.severity === "error" ? t`Problem` : t`Warning`;
}

/**
 * Sends the one approved request: the workspace job description, with provider transmission
 * approved because the person just confirmed it. The host resolves the document; no path is sent.
 */
export async function runJobRequirementsExtraction(
  createOpportunity: NonNullable<JobRequirementsExtractionBinding["createOpportunity"]>,
): Promise<JobRequirementsPhase> {
  try {
    const record = await createOpportunity({
      sources: [
        {
          id: jobDescriptionSourceId,
          kind: "workspace-job-description",
          classification: "job-posting",
        },
      ],
      providerTransmissionApproved: true,
    });
    // The service extracts it in the background: the setup card follows the saved brief until then.
    if (record.extraction === "pending") return { kind: "running", background: true };
    // The day's allowance left the brief for the person: say why instead of an empty summary.
    if (record.extraction === "limited") return { kind: "idle", notice: limitedExtractionNote() };
    return { kind: "done", summary: summarizeJobRequirements(record) };
  } catch (reason: unknown) {
    // A cancelled extraction is the person's own decision, so the card calmly returns to idle.
    if (
      reason instanceof Error &&
      reason.message.trim() === opportunityExtractionCancelledMessage()
    ) {
      return { kind: "idle", notice: opportunityExtractionCancelledMessage() };
    }
    const message =
      reason instanceof Error && reason.message.trim() !== "" ? reason.message : failureFallback();
    return { kind: "failed", message };
  }
}

export type JobRequirementsPhase =
  | { readonly kind: "idle"; readonly notice?: string }
  | { readonly kind: "consent" }
  | {
      readonly kind: "running";
      readonly cancelling?: boolean;
      /** The brief is saved and the service is extracting it; nothing is left to cancel. */
      readonly background?: boolean;
    }
  | { readonly kind: "done"; readonly summary: JobRequirementsSummary }
  | { readonly kind: "failed"; readonly message: string };

export interface JobRequirementsExtractionViewProps {
  readonly phase: JobRequirementsPhase;
  readonly writingModel: JobRequirementsExtractionBinding["writingModel"];
  readonly jobFromUrl?: boolean;
  readonly fixtureMode?: boolean;
  readonly disabled: boolean;
  /** The "Review requirements" action shown once a draft brief was saved. */
  readonly reviewAction?: ReactNode;
  readonly onOpen: () => void;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  /** Cancels the running extraction; the Cancel button is shown only when this is provided. */
  readonly onCancelExtraction?: () => void;
}

const fixtureExtractionNote = () =>
  t`This demo splits the job text into reviewable requirements with local fixtures. Nothing is sent to a provider.`;

/** The demo's consent step: the same Extract choice, worded as a local, offline action. */
function FixtureExtractionConsent({
  disabled,
  onConfirm,
  onCancel,
}: Pick<JobRequirementsExtractionViewProps, "disabled" | "onConfirm" | "onCancel">) {
  return (
    <section className="job-extraction" aria-label={t`Extract requirements consent`}>
      <p className="job-extraction-title">{t`Extract requirements with local fixtures?`}</p>
      <p className="setup-note">{t`Extract splits this application's job text into a draft opportunity brief on this computer. Nothing is sent to a provider.`}</p>
      <div className="job-extraction-actions">
        <button
          className="button button-primary"
          type="button"
          disabled={disabled}
          onClick={onConfirm}
        >{t`Extract`}</button>
        <button
          className="button button-quiet"
          type="button"
          onClick={onCancel}
        >{t`Cancel`}</button>
      </div>
    </section>
  );
}

export function JobRequirementsExtractionView({
  phase,
  writingModel,
  jobFromUrl = false,
  fixtureMode = false,
  disabled,
  reviewAction = null,
  onOpen,
  onConfirm,
  onCancel,
  onCancelExtraction,
}: JobRequirementsExtractionViewProps) {
  const openReplacement = useOpenJobReplacement();
  const providerName = providerDisplayName(writingModel.company);
  const modelName = modelDisplayName(writingModel.model);
  switch (phase.kind) {
    case "idle":
      return (
        <div className="job-extraction">
          {/* An approved job page has no text until extraction fetches it: this is the next step. */}
          {jobFromUrl && !fixtureMode ? (
            <p className="job-extraction-title">{t`Next: extract the job's requirements`}</p>
          ) : null}
          <p className="setup-note">
            {fixtureMode
              ? fixtureExtractionNote()
              : jobFromUrl
                ? t`Your writing model splits the job page into requirements you review.`
                : t`Long or pasted job pages can be split into reviewable requirements with your writing model.`}
          </p>
          {phase.notice === undefined ? null : (
            <p className="setup-note" role="status">
              {phase.notice}
            </p>
          )}
          {/* An approved job page is already the source, so extraction is the step's next action. */}
          <button
            className={jobFromUrl ? "button button-primary" : "button button-outline"}
            type="button"
            disabled={disabled}
            onClick={onOpen}
          >{t`Extract requirements`}</button>
        </div>
      );
    case "consent":
      if (fixtureMode) {
        return (
          <FixtureExtractionConsent disabled={disabled} onConfirm={onConfirm} onCancel={onCancel} />
        );
      }
      return (
        <section className="job-extraction" aria-label={t`Extract requirements consent`}>
          <p className="job-extraction-title">{t`Send the job description to the writing model?`}</p>
          <p className="setup-note">
            {jobFromUrl
              ? t`Extract fetches the job page you approved for this application, then sends its text to ${providerName} (${modelName}) to draft an opportunity brief.`
              : t`Extract sends this workspace's job description to ${providerName} (${modelName}) to draft an opportunity brief.`}
          </p>
          <code className="job-extraction-model">
            {writingModel.company}/{writingModel.model}
          </code>
          <p className="setup-note">
            {jobFromUrl
              ? t`Only that page's text is sent. Your career evidence is not sent. Nothing is fetched or sent until you choose Extract.`
              : t`Only the job description is sent. Your career evidence is not sent. Nothing is sent until you choose Extract.`}
          </p>
          <div className="job-extraction-actions">
            <button
              className="button button-primary"
              type="button"
              disabled={disabled}
              onClick={onConfirm}
            >{t`Extract`}</button>
            <button
              className="button button-quiet"
              type="button"
              onClick={onCancel}
            >{t`Cancel`}</button>
          </div>
        </section>
      );
    case "running": {
      // A job page is read first, so the step names that wait rather than the model's (#1836).
      const readingPage = jobFromUrl && !fixtureMode && phase.background !== true;
      return (
        <div className="job-extraction" role="status">
          <div className="profile-generation-progress-row">
            <span className="profile-generation-spinner" aria-hidden="true" />
            <strong>{readingPage ? t`Reading the job page…` : t`Extracting requirements…`}</strong>
          </div>
          <p className="setup-note">
            {fixtureMode
              ? t`Splitting the job text with local fixtures. Nothing is sent to a provider.`
              : phase.background === true
                ? pendingExtractionNote()
                : readingPage
                  ? t`Redakloop is fetching the job page you approved. Its text then goes to ${providerName} (${modelName}) to split into requirements.`
                  : onCancelExtraction === undefined
                    ? // A host that cannot stop the request does not offer Cancel, so the note does
                      // not promise it (#1832).
                      t`Waiting for ${providerName} (${modelName}). This can take a minute.`
                    : t`Waiting for ${providerName} (${modelName}). Cancel to stop the request; nothing is saved unless extraction finishes.`}
          </p>
          {onCancelExtraction === undefined || phase.background === true ? null : (
            <button
              className="button button-quiet"
              type="button"
              aria-label={t`Cancel extraction`}
              disabled={phase.cancelling === true}
              onClick={onCancelExtraction}
            >{t`Cancel`}</button>
          )}
        </div>
      );
    }
    case "done":
      if (phase.summary.requirementCount === 0) {
        return (
          <div className="job-extraction" role="status">
            <p className="job-extraction-title">{noRequirementsFoundTitle()}</p>
            <p className="setup-note">{noRequirementsFoundNote()}</p>
            {phase.summary.issues.length === 0 ? null : (
              <ul className="job-extraction-issues">
                {phase.summary.issues.map((issue) => (
                  <li key={issue.id}>
                    <strong>{issueLabel(issue)}:</strong> {issue.message}
                  </li>
                ))}
              </ul>
            )}
            <button
              className="button button-outline"
              type="button"
              disabled={disabled}
              onClick={onOpen}
            >{t`Extract again`}</button>
          </div>
        );
      }
      return (
        <div className="job-extraction" role="status">
          <p className="job-extraction-title">{t`Draft brief saved`}</p>
          <dl className="job-extraction-facts">
            <div>
              <dt>{t`Brief`}</dt>
              <dd>
                <code>{phase.summary.briefId}</code> {t`version`} {phase.summary.version} (
                {phase.summary.status})
              </dd>
            </div>
            <div>
              <dt>{t`Extracted`}</dt>
              <dd>
                {countedNouns.requirement(phase.summary.requirementCount)},{" "}
                {phase.summary.responsibilityCount === 1
                  ? t`1 responsibility`
                  : t`${phase.summary.responsibilityCount} responsibilities`}
              </dd>
            </div>
          </dl>
          {phase.summary.issues.length === 0 ? null : (
            <ul className="job-extraction-issues">
              {phase.summary.issues.map((issue) => (
                <li key={issue.id}>
                  <strong>{issueLabel(issue)}:</strong> {issue.message}
                </li>
              ))}
            </ul>
          )}
          <p className="setup-note">{t`This is a draft: it has not been reviewed and cannot start a run yet.`}</p>
          {reviewAction}
        </div>
      );
    case "failed":
      return (
        <div className="job-extraction" role="alert">
          <p className="job-extraction-title">{t`Requirements were not extracted`}</p>
          <p className="setup-note">{phase.message}</p>
          <div className="job-extraction-actions">
            {openReplacement === null ? null : (
              <button
                className="button button-primary"
                type="button"
                disabled={disabled}
                onClick={openReplacement}
              >{t`Paste text or attach a file`}</button>
            )}
            <button
              className="button button-outline"
              type="button"
              disabled={disabled}
              onClick={onOpen}
            >{t`Try again`}</button>
          </div>
        </div>
      );
  }
}

/** Setup card 01 action: extract reviewable requirements from the workspace's job description. */
export function JobRequirementsExtraction({
  binding,
  openSignal = 0,
  automatic = false,
}: {
  readonly binding: JobRequirementsExtractionBinding;
  /** Raising this number opens the consent step, for the start blocker's guided action. */
  readonly openSignal?: number;
  /**
   * Redakloop reads the job ad for the person on the simple path (#3600): extraction starts once
   * on its own, with no consent step, since only the job description is sent.
   */
  readonly automatic?: boolean;
}) {
  const [phase, setPhase] = useState<JobRequirementsPhase>(
    automatic && binding.createOpportunity !== undefined && !binding.disabled
      ? { kind: "running" }
      : { kind: "idle" },
  );
  const autoStarted = useRef(false);
  const createRef = useRef(binding.createOpportunity);
  createRef.current = binding.createOpportunity;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the extraction starts once, on mount
  useEffect(() => {
    const create = createRef.current;
    if (!automatic || autoStarted.current || create === undefined || binding.disabled) return;
    autoStarted.current = true;
    void runJobRequirementsExtraction(create).then(setPhase);
  }, []);
  const handledSignal = useRef(openSignal);
  useEffect(() => {
    if (openSignal === handledSignal.current) return;
    handledSignal.current = openSignal;
    setPhase((current) => (current.kind === "idle" ? { kind: "consent" } : current));
  }, [openSignal]);
  const { createOpportunity, cancelOpportunityExtraction } = binding;
  if (createOpportunity === undefined) return null;
  const briefOperations = briefOperationsOf(binding);

  const confirm = () => {
    setPhase({ kind: "running" });
    // A screen left mid-extraction stays mounted while hidden, so it still records the outcome.
    void runJobRequirementsExtraction(createOpportunity).then(setPhase);
  };

  const cancelExtraction = () => {
    if (cancelOpportunityExtraction === undefined) return;
    setPhase((current) =>
      current.kind === "running" ? { kind: "running", cancelling: true } : current,
    );
    // The cancelled create request settles the card; a failed cancel leaves it cancellable.
    void cancelOpportunityExtraction().catch(() => {
      setPhase((current) => (current.kind === "running" ? { kind: "running" } : current));
    });
  };

  return (
    <JobRequirementsExtractionView
      phase={phase}
      writingModel={binding.writingModel}
      {...(binding.jobFromUrl === true ? { jobFromUrl: true } : {})}
      {...(binding.fixtureMode === true ? { fixtureMode: true } : {})}
      disabled={binding.disabled}
      reviewAction={
        briefOperations === undefined || phase.kind !== "done" ? null : (
          <OpportunityBriefReviewAction
            briefId={phase.summary.briefId}
            operations={briefOperations}
            disabled={binding.disabled}
            {...(binding.onBriefChanged === undefined
              ? {}
              : { onBriefChanged: binding.onBriefChanged })}
          />
        )
      }
      onOpen={() => setPhase({ kind: "consent" })}
      onConfirm={confirm}
      onCancel={() => setPhase({ kind: "idle" })}
      {...(cancelOpportunityExtraction === undefined
        ? {}
        : { onCancelExtraction: cancelExtraction })}
    />
  );
}
