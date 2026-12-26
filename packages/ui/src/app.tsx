import type { ModelProfileReferences } from "@draft-loop/application/model-profile-selection";
import { t } from "@lingui/core/macro";
import { ActivityNotices, useWorkspaceActivity } from "./activity-notices.js";
import {
  type ActivityNotice,
  activityTouchesRun,
  activityNotices as noticesForActivity,
  noticesToShow,
  withNotices,
} from "./activity-notices-model.js";
import { AppMenu } from "./app-menu.js";
import { pageOutOfSight, sendBrowserNotices, useBrowserNotices } from "./browser-notices.js";
import type { FindingsReportFormat } from "./findings-report-contract.js";
import { modelDisplayName } from "./model-profile-presentation.js";
import { SettingsPage, SettingsRow } from "./settings-page.js";
import { ThemeSetting } from "./theme-setting.js";
// English is active before the first render; a host may switch it with ScreensI18nProvider.
import "./i18n.js";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdvancedOption, AdvancedOptions } from "./advanced-options.js";
import type {
  ApplicationModelProfilesView,
  ApplicationSummaryView,
} from "./application-contract.js";
import { ApplicationLanguageControl } from "./application-language.js";
import {
  ApplicationModelPairControl,
  applicationPairForValue,
  workspacePairSides,
  workspaceScopedState,
} from "./application-model-pair.js";
import { ApplicationNameNudge, ApplicationTitle } from "./application-name.js";
import { needsApplicationName } from "./application-name-model.js";
import { ApplicationSetupSummary } from "./application-setup-summary.js";
import { BrandMark } from "./brand-mark.js";
import {
  type ModelCompany,
  type ModelsPreviewIndependenceResult,
  modelCompanies,
} from "./bridge.js";
import { CareerEvidenceCard } from "./career-evidence-card.js";
import {
  type CareerFlowStep,
  CareerFlowStrip,
  careerEvidenceLockedDuringGeneration,
} from "./career-flow.js";
import { CareerEvidencePage, CareerProfilePage } from "./career-pages.js";
import { CompactHistoryAction } from "./compact-history.js";
import { countedNouns } from "./counted-nouns.js";
import { DisplaySetting, useShowEverything } from "./display-preference.js";
import { HomeScreen, type HomeSection, WorkspaceBackButton } from "./home.js";
import {
  applicationRunToOpen,
  applicationsView,
  applicationView,
  evidenceView,
  type HomeActivity,
  homeActionsBlockedReason,
  homeView,
  profileView,
  settingsView,
  type WorkspaceView,
} from "./home-model.js";
import { HostApplicationPanel, HostWorkspaceSettings, useHostSettings } from "./host-panels.js";
import type { JobRequirementsExtractionBinding } from "./job-requirements-extraction.js";
import { KeptPage } from "./kept-page.js";
import { KnowledgeWorkspace } from "./knowledge.js";
import { KNOWN_GAP_RATIONALE } from "./known-gaps.js";
import { LocalWriterWarning } from "./local-writer-warning.js";
import type {
  CandidateProfileSelection,
  FindingDecision,
  ReviewAction,
  ReviewScreenState,
} from "./model.js";
import { ModelEditorSummary } from "./model-editor-summary.js";
import {
  parseModelProfileSupportResult,
  type SavedModelProfilesResult,
} from "./model-profile-bridge.js";
import { ModelProfilePicker } from "./model-profile-picker.js";
import {
  type AppliedModelProfileSelection,
  type ModelProfileSupportState,
  modelProfileCatalog,
  modelProfileEntryForReference,
  modelProfileNotSupportedMessage,
  modelProfilePresets,
  modelProfileRouteIsSupported,
  modelProfileStartDisabledReason,
  modelProfileSupportForContext,
  modelProfileSupportUnavailableMessage,
  modelProfileWarning,
  presetReferencesMatchingPreflight,
  profileReferencesMatchPreflight,
  reviewActionWithModelProfiles,
  type SavedModelProfilesState,
  savedModelProfilesNotice,
  workspaceModelsForProfileReferences,
} from "./model-profile-picker-state.js";
import { hasFallbackModelSuggestions, ModelSuggestionDatalist } from "./model-suggestions.js";
import {
  createReviewScreenPort,
  HostBridgeError,
  type HostSetupPort,
  type WorkspaceModelSelection,
} from "./native.js";
import type { NewApplicationJob } from "./new-application-model.js";
import {
  backTarget,
  goBack,
  initialPageNavigation,
  navigateTo,
  type PageNavigation,
  pageErrorAfterMove,
  pageKey,
  pageLabel,
  renameApplicationPage,
} from "./page-navigation.js";
import { hasCanonicalCandidateProfileCapabilities, ProfileWorkspace } from "./profile.js";
import type { ProfileGenerationActivity } from "./profile-generation-progress.js";
import { LedgerNearContext } from "./profile-ledger-near.js";
import { serverHeldProviderSignIn } from "./provider-sign-in-readiness.js";
import { ReviewWorkspace } from "./review.js";
import { useReviewAccomplishments } from "./review-accomplishments.js";
import { createReviewActionDispatcher, type PendingReviewAction } from "./review-dispatch.js";
import {
  appliedSelectionFromSaved,
  clearSavedModelProfiles,
  loadSavedModelProfilesState,
  saveAppliedModelProfiles,
} from "./saved-model-profiles.js";
import { ScreenLanguageSetting } from "./screen-language.js";
import {
  candidateProfilePendingBlockerMessage,
  candidateProfileStartBlockerMessage,
} from "./start-checklist-model.js";
import { TestingModelWarning } from "./testing-model-warning.js";
import { ThemeToggle } from "./theme.js";
import { ModelsIcon } from "./workspace-action-icons.js";
import { type WorkspaceActivity, WorkspaceActivityBar } from "./workspace-activity.js";
import { workspaceModelEditorDraftFromState } from "./workspace-model-editor.js";
import {
  workspaceModelSettingsBlocker,
  workspaceModelSettingsDraft,
  workspaceModelSettingsFailureMessage,
  workspaceModelSettingsInput,
  workspaceModelSettingsNeedsFreshAcknowledgement,
} from "./workspace-model-settings.js";
import { WorkspaceModelSummary } from "./workspace-model-summary.js";
import {
  isWorkspaceContextCurrent,
  isWorkspaceContextLost,
  WorkspaceRecovery,
} from "./workspace-recovery.js";
import { isNoWorkspaceRefusal, WorkspaceStartIntro } from "./workspace-start-intro.js";
import { WorkspaceTitle } from "./workspace-title.js";
import { WritingPolicyEditAction } from "./writing-policy-editor.js";

const runRefreshIntervalMs = 750;

type BulkFindingDecision = Exclude<FindingDecision, "pending">;

export async function dispatchFindingDecisions(
  state: ReviewScreenState,
  findingIds: readonly string[],
  decision: BulkFindingDecision,
  dispatch: (state: ReviewScreenState, action: ReviewAction) => Promise<ReviewScreenState>,
  onProgress: (state: ReviewScreenState) => void = () => undefined,
  rationale?: string,
): Promise<ReviewScreenState> {
  // Several decisions go in one request, so the host rebuilds the review once (#3680).
  if (findingIds.length > 1) {
    const next = await dispatch(state, {
      type: "finding-decisions",
      findingIds,
      decision,
      ...(rationale === undefined ? {} : { rationale }),
    });
    onProgress(next);
    return next;
  }
  let next = state;
  for (const findingId of findingIds) {
    next = await dispatch(next, {
      type: "finding-decision",
      findingId,
      decision,
      ...(rationale === undefined ? {} : { rationale }),
    });
    onProgress(next);
  }
  return next;
}

/**
 * How long a typed model id settles before the pairing is asked about.
 *
 * The preview is a local derivation rather than a provider call, so this is
 * about not asking a question of a half-typed id, not about cost.
 */
const independencePreviewDebounceMs = 250;

/** The workspace-setup form's fields, as a person leaves them. */
export interface WorkspaceSetupDraft {
  readonly name: string;
  readonly authorCompany: ModelCompany;
  readonly authorModel: string;
  readonly criticCompany: ModelCompany;
  readonly criticModel: string;
  readonly localEndpoint: string;
  readonly independenceOverrideRationale: string;
  readonly maxRounds: number;
}

export const initialWorkspaceSetupDraft: WorkspaceSetupDraft = Object.freeze({
  name: "draft-loop-workspace",
  // The Balanced pair: a default is never a testing-only model (#4117).
  authorCompany: "anthropic",
  authorModel: "claude-sonnet-5-5",
  criticCompany: "openai",
  criticModel: "gpt-6.1-terra",
  localEndpoint: "",
  independenceOverrideRationale: "",
  maxRounds: 3,
});

/** What `models.list` has said about one company so far. */
export type ModelDiscoveryState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | {
      readonly status: "ready";
      readonly models: readonly string[];
      readonly source: "live" | "cache";
      readonly truncated: boolean;
    }
  | { readonly status: "unavailable"; readonly reason: string };

/**
 * What `models.preview-independence` has said about the current pairing.
 *
 * The result is carried whole rather than reduced to a boolean here. Nothing
 * in this module decides whether two models are independent: that rule lives
 * in the domain, and a renderer that recomputed it would go on showing the old
 * answer after the rule moved, which is the defect ADR 0005 was written after.
 */
export type IndependencePreviewState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly result: ModelsPreviewIndependenceResult }
  | { readonly status: "unavailable"; readonly reason: string };

export type ModelSide = "author" | "critic";

const modelCompanyLabels = (): Readonly<Record<ModelCompany, string>> => ({
  anthropic: t`Anthropic`,
  openai: "OpenAI",
  zai: "Z.ai (DeepInfra)",
  google: t`Google (Gemini)`,
  mistral: t`Mistral AI`,
  local: t`Local model server`,
});

const modelSideLabels = (): Readonly<Record<ModelSide, string>> => ({
  author: t`Author`,
  critic: t`Critic`,
});

/** The option value that turns a discovered list back into a free-text field. */
export const otherModelOptionValue = "__other__";

function isModelCompany(value: string): value is ModelCompany {
  return (modelCompanies as readonly string[]).includes(value);
}

function messageOf(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message.trim() !== "" ? reason.message : fallback;
}

export { candidateProfilePendingBlockerMessage, candidateProfileStartBlockerMessage };
export const candidateKnowledgePendingBlockerMessage = () =>
  t`Wait for candidate knowledge selection to finish before starting a review.`;

export function candidateProfileStartDisabledReason(
  profileCapabilitiesPresent: boolean,
  selectedProfile: CandidateProfileSelection | null,
  knowledgePending = false,
  profilePending = false,
): string | null {
  if (knowledgePending) return candidateKnowledgePendingBlockerMessage();
  if (profilePending) return candidateProfilePendingBlockerMessage();
  return profileCapabilitiesPresent && selectedProfile === null
    ? candidateProfileStartBlockerMessage()
    : null;
}

export function reviewActionWithCandidateProfile(
  action: ReviewAction,
  selectedProfile: CandidateProfileSelection | null,
): ReviewAction {
  return action.type === "start" && selectedProfile !== null
    ? { ...action, candidateProfile: selectedProfile }
    : action;
}

/** Whether a `local` company on either side means an endpoint field is in play. */
export function requiresLocalEndpoint(draft: WorkspaceSetupDraft): boolean {
  return draft.authorCompany === "local" || draft.criticCompany === "local";
}

/**
 * Whether the model id is chosen from a list or typed.
 *
 * Discovery is best effort, so every path that does not end in a usable list
 * lands on free text: an unreachable provider, a provider with nothing to say,
 * a host with no discovery at all, a local server this workspace has not
 * created yet, and a person who wants a model the list does not carry.
 */
export function modelInputMode(
  company: ModelCompany,
  discovery: ModelDiscoveryState,
  localEndpointNamed: boolean,
  typingOwnModel: boolean,
): "list" | "text" {
  if (typingOwnModel) return "text";
  if (company === "local" && localEndpointNamed) return "text";
  return discovery.status === "ready" && discovery.models.length > 0 ? "list" : "text";
}

/**
 * The line under a model field explaining where its options came from, or why
 * there are none. A free-text fallback with no explanation reads as a defect.
 */
export function modelDiscoveryNote(
  company: ModelCompany,
  discovery: ModelDiscoveryState,
  localEndpointNamed: boolean,
  editMode = false,
): string {
  if (company === "local" && localEndpointNamed) {
    if (editMode) {
      return t`Model discovery uses the default local server, not this workspace address. Type the model id served at the local address below.`;
    }
    return t`Model discovery can only ask the default local server until this workspace exists, and you named a different address. Type the model id your server serves.`;
  }
  switch (discovery.status) {
    case "idle":
      return "";
    case "loading":
      return t`Asking ${modelCompanyLabels()[company]} which models are available…`;
    case "unavailable":
      return t`Models could not be listed. ${discovery.reason} Type the model id instead; ${editMode ? "a model list is optional for saving settings." : "this does not stop the workspace being created."}`;
    case "ready":
      if (discovery.models.length === 0) {
        return t`${modelCompanyLabels()[company]} listed no models. Type the model id instead; ${editMode ? "a model list is optional for saving settings." : "this does not stop the workspace being created."}`;
      }
      {
        const listed = countedNouns.model(discovery.models.length);
        const lead =
          discovery.source === "cache"
            ? discovery.truncated
              ? t`${listed} listed from a recent lookup, and the provider had more.`
              : t`${listed} listed from a recent lookup.`
            : discovery.truncated
              ? t`${listed} listed by the provider, and the provider had more.`
              : t`${listed} listed by the provider.`;
        return `${lead} ${t`Choose “Other model…” to type one that is not listed.`}`;
      }
  }
}

/**
 * A side's filter text, remembered against the company it was typed for.
 *
 * The company is carried with the text rather than beside it so that changing
 * company cannot leave a stale filter behind: a filter typed for one provider
 * says nothing about the next provider's list, and a reset that has to be
 * remembered at every call site is a reset that will eventually be forgotten.
 */
export interface ModelFilterState {
  readonly company: ModelCompany;
  readonly text: string;
}

/** The filter as it applies to the company now selected; blank if it was another's. */
export function modelFilterText(filter: ModelFilterState, company: ModelCompany): string {
  return filter.company === company ? filter.text : "";
}

/** Which of a company's models a filter leaves in the select, and what to say. */
export interface ModelFilterResult {
  /** The options to render, in the provider's own order. */
  readonly options: readonly string[];
  /** How many ids the filter actually matched. */
  readonly matched: number;
  /** Whether the current selection had to be retained beyond the matching ids. */
  readonly keptSelected: boolean;
  /** The line under the filter field, or "" when nothing is being filtered. */
  readonly note: string;
}

/**
 * Narrow a discovered list by a typed fragment of a model id.
 *
 * Two rules make this safe to do to a control someone has already used. The
 * current selection is always listed, matching or not, because a select that
 * quietly drops the chosen option reads as the choice having been lost rather
 * than as the list having been narrowed. And no match is a sentence rather
 * than an empty box: a list with nothing in it gives a person nothing to do.
 *
 * This is presentation only. It decides what the select shows, never what the
 * draft holds, so what is submitted is what was chosen either way.
 */
export function filterModelOptions(
  models: readonly string[],
  filter: string,
  selected: string,
): ModelFilterResult {
  const wanted = filter.trim();
  if (wanted === "") {
    const keptSelected = selected !== "" && !models.includes(selected);
    return {
      options: keptSelected ? [...models, selected] : models,
      matched: models.length,
      keptSelected,
      note: "",
    };
  }
  const needle = wanted.toLowerCase();
  const matched = new Set(models.filter((model) => model.toLowerCase().includes(needle)));
  const keptSelected = selected !== "" && !matched.has(selected);
  const providerOptions = models.filter(
    (model) => matched.has(model) || (keptSelected && model === selected),
  );
  const options =
    keptSelected && !models.includes(selected) ? [...providerOptions, selected] : providerOptions;
  const total = countedNouns.model(models.length);
  const wayOut = t`Clear the filter to see all ${total}, or choose “Other model…” to type an id.`;
  if (matched.size === 0) {
    return {
      options,
      matched: 0,
      keptSelected,
      note: keptSelected
        ? t`No model id contains “${wanted}”, so only the model you chose is listed. ${wayOut}`
        : t`No model id contains “${wanted}”. ${wayOut}`,
    };
  }
  const shown = t`Showing ${matched.size} of ${total} matching “${wanted}”`;
  return {
    options,
    matched: matched.size,
    keptSelected,
    note: keptSelected ? t`${shown}, and the model you chose.` : `${shown}.`,
  };
}

/** How the setup form presents what the pairing would record. */
export interface IndependencePreviewSummary {
  readonly tone: "independent" | "shared" | "unrecorded";
  readonly mark: string;
  readonly detail: string;
  readonly lineages: string | null;
}

/**
 * The verdict wording, in the words the trust strip and the CLI already use.
 *
 * A lineage is an operator label that nothing verifies, so the distinct case
 * says what was claimed and immediately says what the claim is worth, and no
 * branch reads as proof of independence.
 */
export function independencePreviewSummary(
  preview: IndependencePreviewState,
  independenceOverrideRationale: string,
): IndependencePreviewSummary {
  switch (preview.status) {
    case "idle":
      return {
        tone: "unrecorded",
        mark: "not checked",
        detail: t`Name an author model and a critic model, and this will say whether the pairing counts as independent.`,
        lineages: null,
      };
    case "loading":
      return {
        tone: "unrecorded",
        mark: "checking",
        detail: t`Checking whether the author and critic lineages differ…`,
        lineages: null,
      };
    case "unavailable":
      return {
        tone: "unrecorded",
        mark: "not checked",
        detail: t`This pairing could not be checked. ${preview.reason} The workspace can still be created, and the run itself refuses a shared lineage unless a rationale is recorded.`,
        lineages: null,
      };
    case "ready": {
      const lineages = t`Claimed lineages: author ${preview.result.authorLineage}; critic ${preview.result.criticLineage}`;
      if (preview.result.lineagesDistinct) {
        return {
          tone: "independent",
          mark: "lineages differ",
          detail: t`Author and critic lineages differ, as claimed. A lineage is an operator label that nothing verifies; two labels can name the same weights.`,
          lineages,
        };
      }
      if (independenceOverrideRationale.trim() !== "") {
        return {
          tone: "shared",
          mark: "overridden",
          detail: t`Author and critic would share one lineage, so this critique would not be independent; the workspace will record your rationale.`,
          lineages,
        };
      }
      return {
        tone: "shared",
        mark: "not independent",
        detail: t`Author and critic would share one lineage, so this critique would not be independent. Choose a different model on one side, or record why one lineage on both sides is acceptable.`,
        lineages,
      };
    }
  }
}

/** Whether a shared lineage is holding creation back for want of a rationale. */
export function sharedLineageBlocksCreation(
  preview: IndependencePreviewState,
  independenceOverrideRationale: string,
): boolean {
  return (
    preview.status === "ready" &&
    !preview.result.lineagesDistinct &&
    independenceOverrideRationale.trim() === ""
  );
}

/** Why the create button is not available, or null when it is. */
export function workspaceSetupBlocker(
  draft: WorkspaceSetupDraft,
  preview: IndependencePreviewState,
): string | null {
  if (draft.name.trim() === "") return t`Name the workspace before creating it.`;
  if (!Number.isInteger(draft.maxRounds) || draft.maxRounds < 1 || draft.maxRounds > 20) {
    return t`Choose a maximum round count between 1 and 20.`;
  }
  if (draft.authorModel.trim() === "" || draft.criticModel.trim() === "") {
    return t`Name an author model and a critic model before creating the workspace.`;
  }
  if (sharedLineageBlocksCreation(preview, draft.independenceOverrideRationale)) {
    return t`Record why one lineage on both sides is acceptable before creating the workspace.`;
  }
  return null;
}

/** The draft as `workspace.create` input; blanks are left to the workspace. */
export function workspaceModelSelection(draft: WorkspaceSetupDraft): WorkspaceModelSelection {
  return {
    authorCompany: draft.authorCompany,
    authorModel: draft.authorModel,
    criticCompany: draft.criticCompany,
    criticModel: draft.criticModel,
    ...(requiresLocalEndpoint(draft) ? { localEndpoint: draft.localEndpoint } : {}),
    independenceOverrideRationale: draft.independenceOverrideRationale,
    maxRounds: draft.maxRounds,
  };
}

/**
 * A refused creation, said in terms of the field that can be corrected.
 *
 * The boundary refuses a non-loopback local endpoint before any directory is
 * created, and reports it as invalid input like any other refusal. Naming the
 * endpoint here turns a generic refusal back into something to fix; the rule
 * itself is not restated, because the boundary stays the authority on it.
 */
export function workspaceSetupFailureMessage(reason: unknown, draft: WorkspaceSetupDraft): string {
  const base = messageOf(reason, t`The workspace could not be created.`);
  const refusedInput = reason instanceof HostBridgeError && reason.code === "invalid-input";
  if (refusedInput && requiresLocalEndpoint(draft) && draft.localEndpoint.trim() !== "") {
    return t`${base} Check the local model server address: it must be on this machine, such as http://127.0.0.1:11434/v1, and carry no username or password.`;
  }
  return base;
}

interface ModelSideFieldsProps {
  readonly side: ModelSide;
  readonly company: ModelCompany;
  readonly model: string;
  readonly discovery: ModelDiscoveryState;
  readonly localEndpointNamed: boolean;
  readonly typingOwnModel: boolean;
  readonly filter: string;
  readonly disabled: boolean;
  readonly editMode?: boolean;
  readonly onCompanyChange: (company: ModelCompany) => void;
  readonly onModelChange: (model: string) => void;
  readonly onFilterChange: (filter: string) => void;
  readonly onTypeOwnModel: () => void;
}

function ModelSideFields({
  side,
  company,
  model,
  discovery,
  localEndpointNamed,
  typingOwnModel,
  filter,
  disabled,
  editMode = false,
  onCompanyChange,
  onModelChange,
  onFilterChange,
  onTypeOwnModel,
}: ModelSideFieldsProps) {
  const label = modelSideLabels()[side];
  const mode = modelInputMode(company, discovery, localEndpointNamed, typingOwnModel);
  const note = modelDiscoveryNote(company, discovery, localEndpointNamed, editMode);
  const fallbackSuggestions = hasFallbackModelSuggestions(
    company,
    discovery.status,
    discovery.status === "ready" ? discovery.models.length : 0,
  );
  const listed = discovery.status === "ready" ? discovery.models : [];
  const filtered = filterModelOptions(listed, filter, model);
  const filterNoteId = `setup-model-filter-note-${side}`;
  return (
    <fieldset className="setup-side">
      <legend>
        {label} {t`model`}
      </legend>
      <label className="setup-field">
        <span>{t`Company`}</span>
        <select
          value={company}
          disabled={disabled}
          aria-label={t`${label} company`}
          onChange={(event) => {
            if (isModelCompany(event.target.value)) onCompanyChange(event.target.value);
          }}
        >
          {modelCompanies.map((candidate) => (
            <option key={candidate} value={candidate}>
              {modelCompanyLabels()[candidate]}
            </option>
          ))}
        </select>
      </label>
      {/* A hundred-odd ids is not a choice anyone can make from a list, so the
          filter narrows what the select carries. It is a plain text field
          above a native select on purpose: the platform keeps its own
          keyboard and screen-reader behaviour, which a hand-rolled combobox
          would have to reimplement. */}
      {mode === "list" ? (
        <>
          <label className="setup-field" htmlFor={`setup-model-filter-${side}`}>
            <span>{t`Filter`}</span>
            <input
              id={`setup-model-filter-${side}`}
              type="text"
              value={filter}
              disabled={disabled}
              placeholder={t`part of a model id`}
              aria-label={t`Filter ${label} models`}
              aria-describedby={filterNoteId}
              onChange={(event) => onFilterChange(event.target.value)}
            />
          </label>
          <p
            id={filterNoteId}
            className={`setup-note setup-filter-note${
              filtered.matched === 0 ? " setup-filter-empty" : ""
            }`}
            role="status"
            aria-live="polite"
          >
            {filtered.note}
          </p>
        </>
      ) : null}
      {/* The model control changes shape with what discovery found, so the
          label points at it by id rather than by containment: the association
          has to survive a select becoming a text field. */}
      <label className="setup-field" htmlFor={`setup-model-${side}`}>
        <span>{t`Model`}</span>
        {mode === "list" ? (
          <select
            id={`setup-model-${side}`}
            value={filtered.options.includes(model) ? model : ""}
            disabled={disabled}
            aria-label={t`${label} model`}
            onChange={(event) => {
              if (event.target.value === otherModelOptionValue) onTypeOwnModel();
              else onModelChange(event.target.value);
            }}
          >
            <option value="">{t`Choose a model…`}</option>
            {filtered.options.map((candidate) => (
              <option key={candidate} value={candidate}>
                {candidate}
              </option>
            ))}
            <option value={otherModelOptionValue}>{t`Other model…`}</option>
          </select>
        ) : (
          <input
            id={`setup-model-${side}`}
            type="text"
            value={model}
            disabled={disabled}
            placeholder={t`model id`}
            aria-label={t`${label} model`}
            {...(fallbackSuggestions ? { list: `setup-model-suggestions-${side}` } : {})}
            onChange={(event) => onModelChange(event.target.value)}
          />
        )}
      </label>
      {mode === "text" && fallbackSuggestions ? (
        <ModelSuggestionDatalist
          id={`setup-model-suggestions-${side}`}
          company={company}
          role={side}
        />
      ) : null}
      {note === "" ? null : <p className="setup-note">{note}</p>}
    </fieldset>
  );
}

interface WorkspaceSetupFormProps {
  readonly draft: WorkspaceSetupDraft;
  readonly discovery: Readonly<Record<ModelCompany, ModelDiscoveryState>>;
  readonly preview: IndependencePreviewState;
  readonly typingOwnModel: Readonly<Record<ModelSide, boolean>>;
  readonly modelFilters: Readonly<Record<ModelSide, ModelFilterState>>;
  readonly busy: boolean;
  readonly editMode?: boolean;
  readonly errorMessage?: string | null;
  readonly onDraftChange: (draft: WorkspaceSetupDraft) => void;
  readonly onModelFilterChange: (side: ModelSide, filter: ModelFilterState) => void;
  readonly onTypeOwnModel: (side: ModelSide) => void;
  readonly onCreate?: (() => void) | undefined;
  readonly onSave?: (() => void) | undefined;
  readonly onCancel?: (() => void) | undefined;
  readonly onCreateDemo?: (() => void) | undefined;
  readonly onOpen?: (() => void) | undefined;
}

/**
 * Custom model editing for an existing workspace.
 *
 * Presentational on purpose: every asynchronous answer it shows — the model
 * lists, the independence verdict — arrives as a prop from a host command, so
 * the form has nothing to work out and nothing to get out of date.
 */
export function WorkspaceSetupForm({
  draft,
  discovery,
  preview,
  typingOwnModel,
  modelFilters,
  busy,
  editMode = false,
  errorMessage = null,
  onDraftChange,
  onModelFilterChange,
  onTypeOwnModel,
  onCreate,
  onSave,
  onCancel,
  onCreateDemo,
  onOpen,
}: WorkspaceSetupFormProps) {
  const localEndpointNamed = draft.localEndpoint.trim() !== "";
  const summary = independencePreviewSummary(preview, draft.independenceOverrideRationale);
  const blocked = sharedLineageBlocksCreation(preview, draft.independenceOverrideRationale);
  const blocker = editMode
    ? workspaceModelSettingsBlocker(draft, preview)
    : workspaceSetupBlocker(draft, preview);
  const showSuggestionNotice = (side: ModelSide) => {
    const company = side === "author" ? draft.authorCompany : draft.criticCompany;
    const discoveryState = discovery[company];
    return hasFallbackModelSuggestions(
      company,
      discoveryState.status,
      discoveryState.status === "ready" ? discoveryState.models.length : 0,
    );
  };
  return (
    <form
      className="setup-form"
      aria-label={t`workspace model selection`}
      onSubmit={(event) => {
        event.preventDefault();
        if (blocker !== null || busy) return;
        if (editMode) onSave?.();
        else onCreate?.();
      }}
    >
      {editMode ? null : (
        <>
          <label className="setup-field">
            <span>{t`Workspace name`}</span>
            <input
              type="text"
              value={draft.name}
              disabled={busy}
              aria-label={t`Workspace name`}
              onChange={(event) => onDraftChange({ ...draft, name: event.target.value })}
            />
          </label>
          <label className="setup-field setup-round-limit">
            <span>{t`Maximum review rounds`}</span>
            <input
              type="number"
              min={1}
              max={20}
              step={1}
              value={draft.maxRounds}
              disabled={busy}
              aria-label={t`Maximum review rounds`}
              onChange={(event) =>
                onDraftChange({
                  ...draft,
                  maxRounds: event.target.value === "" ? 0 : Number(event.target.value),
                })
              }
            />
            <span className="setup-note">{t`The author and critic stop after this many rounds and return the last fully reviewed draft to you. More rounds can improve convergence but use more time and provider budget.`}</span>
          </label>
        </>
      )}
      {errorMessage === null ? null : (
        <p className="setup-blocker" role="alert">
          {errorMessage}
        </p>
      )}
      {showSuggestionNotice("author") || showSuggestionNotice("critic") ? (
        <p className="setup-note model-suggestion-note">{t`Suggestions show only the tier and role registered in Redakloop; they do not establish account or plan availability or CV quality. IDs are not guaranteed to work with your account, plan, or CLI version. You may type any exact model id. Catalog entries show their review dates; CLI-specific live availability has not been reverified. Provider documentation: Anthropic, OpenAI, DeepInfra, Google, and Mistral.`}</p>
      ) : null}
      <div className="setup-sides">
        <ModelSideFields
          side="author"
          company={draft.authorCompany}
          model={draft.authorModel}
          discovery={discovery[draft.authorCompany]}
          localEndpointNamed={localEndpointNamed}
          typingOwnModel={typingOwnModel.author}
          filter={modelFilterText(modelFilters.author, draft.authorCompany)}
          disabled={busy}
          editMode={editMode}
          onCompanyChange={(authorCompany) => {
            onModelFilterChange("author", { company: authorCompany, text: "" });
            onDraftChange({ ...draft, authorCompany, authorModel: "" });
          }}
          onModelChange={(authorModel) => onDraftChange({ ...draft, authorModel })}
          onFilterChange={(text) =>
            onModelFilterChange("author", { company: draft.authorCompany, text })
          }
          onTypeOwnModel={() => onTypeOwnModel("author")}
        />
        <ModelSideFields
          side="critic"
          company={draft.criticCompany}
          model={draft.criticModel}
          discovery={discovery[draft.criticCompany]}
          localEndpointNamed={localEndpointNamed}
          typingOwnModel={typingOwnModel.critic}
          filter={modelFilterText(modelFilters.critic, draft.criticCompany)}
          disabled={busy}
          editMode={editMode}
          onCompanyChange={(criticCompany) => {
            onModelFilterChange("critic", { company: criticCompany, text: "" });
            onDraftChange({ ...draft, criticCompany, criticModel: "" });
          }}
          onModelChange={(criticModel) => onDraftChange({ ...draft, criticModel })}
          onFilterChange={(text) =>
            onModelFilterChange("critic", { company: draft.criticCompany, text })
          }
          onTypeOwnModel={() => onTypeOwnModel("critic")}
        />
      </div>
      <LocalWriterWarning authorCompany={draft.authorCompany} />
      <TestingModelWarning authorModel={draft.authorModel} criticModel={draft.criticModel} />
      {requiresLocalEndpoint(draft) ? (
        <label className="setup-field">
          <span>{t`Local model server`}</span>
          <input
            type="url"
            value={draft.localEndpoint}
            disabled={busy}
            placeholder={t`http://127.0.0.1:11434/v1`}
            aria-label={t`Local model server address`}
            onChange={(event) => onDraftChange({ ...draft, localEndpoint: event.target.value })}
          />
          <span className="setup-note">{t`A local model must be served from this machine, so only a loopback address is accepted, with no username or password. Leave this empty to use the workspace default.`}</span>
        </label>
      ) : null}
      <div
        className={`trust-badge trust-badge-${summary.tone} setup-independence`}
        role="status"
        aria-live="polite"
      >
        <span className="trust-badge-mark">{summary.mark}</span>
        <span>
          {summary.detail}
          {summary.lineages === null ? null : (
            <span className="setup-lineages">{summary.lineages}</span>
          )}
        </span>
      </div>
      {blocked || draft.independenceOverrideRationale !== "" ? (
        <label className="setup-field">
          <span>{t`Why is one lineage on both sides acceptable? (required)`}</span>
          <textarea
            value={draft.independenceOverrideRationale}
            disabled={busy}
            aria-label={t`Independence override rationale`}
            onChange={(event) =>
              onDraftChange({ ...draft, independenceOverrideRationale: event.target.value })
            }
          />
          <span className="setup-note">{t`This is recorded with every run of the workspace and shown at the approval gate.`}</span>
        </label>
      ) : null}
      {blocker === null ? null : <p className="setup-note setup-blocker">{blocker}</p>}
      <div className="approval-actions">
        <button
          className="button button-primary"
          type="submit"
          disabled={
            busy || blocker !== null || (editMode ? onSave === undefined : onCreate === undefined)
          }
        >
          {editMode ? t`Save models` : t`Create workspace`}
        </button>
        {editMode ? (
          <button
            className="button button-quiet"
            type="button"
            disabled={busy || onCancel === undefined}
            onClick={() => onCancel?.()}
          >{t`Cancel`}</button>
        ) : (
          <>
            <button
              className="button button-quiet"
              type="button"
              disabled={busy || onCreateDemo === undefined}
              onClick={() => onCreateDemo?.()}
            >{t`Try demo workspace`}</button>
            <button
              className="button button-quiet"
              type="button"
              disabled={busy || onOpen === undefined}
              onClick={() => onOpen?.()}
            >{t`Open workspace`}</button>
          </>
        )}
      </div>
    </form>
  );
}

export function App({
  port,
  hostActions,
  startView,
  findStartReview,
}: {
  readonly port?: HostSetupPort;
  /** The page the first workspace opens on, such as Career evidence from a shared link. */
  readonly startView?: WorkspaceView;
  /**
   * Finds the review a link asked for, such as the approval email's, asked once when the first
   * workspace opens. Undefined when this person has no such review.
   */
  readonly findStartReview?: () => Promise<
    { readonly applicationId: string; readonly runId: string } | undefined
  >;
  /**
   * The host's own entries, such as credits, Help and the account, drawn at the foot of the menu
   * and under More on a phone.
   */
  readonly hostActions?: ReactNode;
}) {
  const activePort = useMemo(() => port ?? createReviewScreenPort(), [port]);
  const [state, setState] = useState<ReviewScreenState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ledgerNearText, setLedgerNearText] = useState<string | null>(null);
  const ledgerNear = useMemo(
    () =>
      ledgerNearText === null
        ? null
        : { text: ledgerNearText, clear: () => setLedgerNearText(null) },
    [ledgerNearText],
  );
  // The startup load found no open workspace: show the start page without an error.
  const [noWorkspaceOpen, setNoWorkspaceOpen] = useState(false);
  // Opening a workspace lands on Home; an application's review is one screen inside it.
  const [navigation, setNavigation] = useState<PageNavigation>(() =>
    initialPageNavigation(startView),
  );
  const navigationRef = useRef(navigation);
  navigationRef.current = navigation;
  const view = navigation.view;
  // Home, Applications and Settings are one kept page: they read the same workspace data. Behind
  // another page it stays on the one last shown, so returning finds it as it was left.
  const homeSectionRef = useRef<HomeSection>("home");
  if (view.kind === "home" || view.kind === "applications" || view.kind === "settings") {
    homeSectionRef.current = view.kind;
  }
  const homeSection = homeSectionRef.current;
  const openPage = (to: WorkspaceView) => setNavigation((current) => navigateTo(current, to));
  const [loadedApplicationId, setLoadedApplicationId] = useState<string | null>(null);
  // Each application's own model pair, as last read; `null` while it uses the workspace's.
  const [applicationPairs, setApplicationPairs] = useState<
    Readonly<Record<string, ApplicationModelProfilesView | null>>
  >({});
  // Each application's summary as last read, for its page's name and the naming nudge.
  const [applicationSummaries, setApplicationSummaries] = useState<
    Readonly<Record<string, ApplicationSummaryView>>
  >({});
  // Bumped by the naming nudge to open the application's heading for a name of the person's own.
  const [applicationNameEditRequest, setApplicationNameEditRequest] = useState(0);
  const rememberApplicationPair = (application: ApplicationSummaryView) => {
    setApplicationPairs((current) => ({ ...current, [application.id]: application.modelProfiles }));
    setApplicationSummaries((current) => ({ ...current, [application.id]: application }));
  };
  const [workspaceRecoveryRequired, setWorkspaceRecoveryRequired] = useState(false);
  const [workspaceRecoveryError, setWorkspaceRecoveryError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const refreshFailureRef = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingReviewAction, setPendingReviewAction] = useState<PendingReviewAction | null>(null);
  const [pendingBulkFindingCount, setPendingBulkFindingCount] = useState<number | null>(null);
  const [knowledgePending, setKnowledgePending] = useState(false);
  // Bumped by the Career evidence card to open the knowledge panel's store form.
  const [storeFormRequest, setStoreFormRequest] = useState(0);
  const knowledgePendingRef = useRef(false);
  // Bumped when the workspace's knowledge selection or contents change, so Home's Career evidence
  // summary reads the selected base again.
  const [knowledgeRevision, setKnowledgeRevision] = useState(0);
  const [profilePendingScope, setProfilePendingScope] = useState<{
    readonly workspaceId: string;
    readonly generation: number;
  } | null>(null);
  const profilePendingScopeRef = useRef(profilePendingScope);
  // The profile generation running on the profile page, so Home can show it while it runs.
  const [profileGenerationScope, setProfileGenerationScope] = useState<{
    readonly workspaceId: string;
    readonly generation: number;
    readonly activity: ProfileGenerationActivity;
  } | null>(null);
  const activeWorkspaceIdRef = useRef<string | null>(null);
  const contextGenerationRef = useRef(0);
  const [profileResetEpoch, setProfileResetEpoch] = useState(0);
  const [candidateProfileSelection, setCandidateProfileSelection] = useState<{
    readonly workspaceId: string;
    readonly profile: CandidateProfileSelection;
  } | null>(null);
  const [appliedModelProfiles, setAppliedModelProfiles] =
    useState<AppliedModelProfileSelection | null>(null);
  const [modelProfileSupport, setModelProfileSupport] = useState<ModelProfileSupportState>({
    status: "idle",
  });
  const [savedModelProfiles, setSavedModelProfiles] = useState<SavedModelProfilesState>({
    status: "idle",
  });
  const [modelProfileSupportEpoch, setModelProfileSupportEpoch] = useState(0);
  const modelProfileSupportEpochRef = useRef(modelProfileSupportEpoch);
  modelProfileSupportEpochRef.current = modelProfileSupportEpoch;
  const [reviewActionDispatcher] = useState(() =>
    createReviewActionDispatcher(setPendingReviewAction),
  );
  const [draft, setDraft] = useState<WorkspaceSetupDraft>(initialWorkspaceSetupDraft);
  const [editingModels, setEditingModels] = useState(false);
  const [modelEditorFromCreation, setModelEditorFromCreation] = useState(false);
  const [modelEditorMode, setModelEditorMode] = useState<"profiles" | "custom">("profiles");
  const [modelSettingsError, setModelSettingsError] = useState<string | null>(null);
  const [typingOwnModel, setTypingOwnModel] = useState<Readonly<Record<ModelSide, boolean>>>({
    author: false,
    critic: false,
  });
  const [modelFilters, setModelFilters] = useState<Readonly<Record<ModelSide, ModelFilterState>>>({
    author: { company: initialWorkspaceSetupDraft.authorCompany, text: "" },
    critic: { company: initialWorkspaceSetupDraft.criticCompany, text: "" },
  });
  const [discovery, setDiscovery] = useState<Readonly<Record<ModelCompany, ModelDiscoveryState>>>({
    anthropic: { status: "idle" },
    openai: { status: "idle" },
    zai: { status: "idle" },
    google: { status: "idle" },
    mistral: { status: "idle" },
    local: { status: "idle" },
  });
  const [preview, setPreview] = useState<IndependencePreviewState>({ status: "idle" });
  const requestedCompanies = useRef(new Set<ModelCompany>());
  // A step the host retries itself is in progress too, so the screen keeps refreshing (#1764).
  const activeExecutionStatus =
    state?.providerFailure?.automaticRetry === true ? "running" : state?.execution.status;
  const activeWorkspaceId = state?.workspaceId ?? null;
  const runTraceCapabilities = activePort.runTrace;
  /** Reads a run's trace for Run details; undefined on a host that records none. */
  const loadRunTrace = useMemo(
    () =>
      runTraceCapabilities === undefined || activeWorkspaceId === null
        ? undefined
        : (runId: string) => runTraceCapabilities.getRunTrace(activeWorkspaceId, runId),
    [runTraceCapabilities, activeWorkspaceId],
  );
  const findingsReportCapabilities = activePort.findingsReport;
  /** Saves a run's findings report as a file; undefined on a host without it (#3423). */
  const downloadFindingsReport = useMemo(
    () =>
      findingsReportCapabilities === undefined || activeWorkspaceId === null
        ? undefined
        : (runId: string, format: FindingsReportFormat) =>
            findingsReportCapabilities.download(activeWorkspaceId, runId, format),
    [findingsReportCapabilities, activeWorkspaceId],
  );
  const takenOutCapability = findingsReportCapabilities?.takenOut;
  /** Reads what the simple path took out of a run's CV (#3620); undefined on a host without it. */
  const loadTakenOut = useMemo(
    () =>
      takenOutCapability === undefined || activeWorkspaceId === null
        ? undefined
        : (runId: string) => takenOutCapability(activeWorkspaceId, runId),
    [takenOutCapability, activeWorkspaceId],
  );
  const requirementEvidenceCapabilities = activePort.runRequirementEvidence;
  /** Reads a run's requirement evidence for Run details; undefined on a host without it. */
  const loadRunRequirementEvidence = useMemo(
    () =>
      requirementEvidenceCapabilities === undefined || activeWorkspaceId === null
        ? undefined
        : (runId: string) =>
            requirementEvidenceCapabilities.getRunRequirementEvidence(activeWorkspaceId, runId),
    [requirementEvidenceCapabilities, activeWorkspaceId],
  );
  const workspaceGeneration = contextGenerationRef.current;
  const profilePendingForActiveWorkspace =
    activeWorkspaceId !== null &&
    profilePendingScopeRef.current?.workspaceId === activeWorkspaceId &&
    profilePendingScopeRef.current.generation === workspaceGeneration;
  const profileGenerationForActiveWorkspace =
    activeWorkspaceId !== null &&
    profileGenerationScope?.workspaceId === activeWorkspaceId &&
    profileGenerationScope.generation === workspaceGeneration
      ? profileGenerationScope.activity
      : null;
  const previousWorkspaceIdRef = useRef<string | null>(null);
  activeWorkspaceIdRef.current = activeWorkspaceId;
  const isCurrentWorkspaceContext = useCallback(
    (workspaceId: string, generation: number) =>
      isWorkspaceContextCurrent(
        workspaceId,
        generation,
        activeWorkspaceIdRef.current,
        contextGenerationRef.current,
      ),
    [],
  );
  const onProfilePendingChange = useCallback(
    (workspaceId: string, generation: number, pending: boolean) => {
      if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
      const current = profilePendingScopeRef.current;
      if (pending) {
        const next = { workspaceId, generation };
        profilePendingScopeRef.current = next;
        setProfilePendingScope(next);
      } else if (current?.workspaceId === workspaceId && current.generation === generation) {
        profilePendingScopeRef.current = null;
        setProfilePendingScope(null);
      }
    },
    [isCurrentWorkspaceContext],
  );
  const onProfileGenerationChange = useCallback(
    (workspaceId: string, generation: number, activity: ProfileGenerationActivity | null) => {
      if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
      setProfileGenerationScope(activity === null ? null : { workspaceId, generation, activity });
    },
    [isCurrentWorkspaceContext],
  );
  const profileGenerationChange = useMemo(
    () => (workspaceId: string, activity: ProfileGenerationActivity | null) =>
      onProfileGenerationChange(workspaceId, workspaceGeneration, activity),
    [onProfileGenerationChange, workspaceGeneration],
  );
  const profilePendingChange = useMemo(
    () => (workspaceId: string, pending: boolean) =>
      onProfilePendingChange(workspaceId, workspaceGeneration, pending),
    [onProfilePendingChange, workspaceGeneration],
  );
  const enterWorkspaceRecovery = useCallback(
    (workspaceId: string, generation: number, reason: unknown): boolean => {
      if (
        !isWorkspaceContextLost(
          reason,
          workspaceId,
          generation,
          activeWorkspaceIdRef.current,
          contextGenerationRef.current,
        )
      ) {
        return false;
      }
      contextGenerationRef.current += 1;
      activeWorkspaceIdRef.current = null;
      setState(null);
      setError(null);
      setImportError(null);
      setPendingReviewAction(null);
      setPendingBulkFindingCount(null);
      knowledgePendingRef.current = false;
      setKnowledgePending(false);
      profilePendingScopeRef.current = null;
      setProfilePendingScope(null);
      setProfileGenerationScope(null);
      setBusy(false);
      setCandidateProfileSelection((current) =>
        current?.workspaceId === workspaceId ? null : current,
      );
      setAppliedModelProfiles((current) => (current?.workspaceId === workspaceId ? null : current));
      setProfileResetEpoch((current) => current + 1);
      setWorkspaceRecoveryError(null);
      setWorkspaceRecoveryRequired(true);
      return true;
    },
    [],
  );
  useEffect(() => {
    if (previousWorkspaceIdRef.current !== activeWorkspaceId) {
      knowledgePendingRef.current = false;
      setKnowledgePending(false);
    }
    previousWorkspaceIdRef.current = activeWorkspaceId;
  }, [activeWorkspaceId]);
  useEffect(() => {
    if (activeWorkspaceId === null || activePort.configureModels === undefined) {
      setModelProfileSupport({ status: "idle" });
      return;
    }
    const workspaceId = activeWorkspaceId;
    const generation = workspaceGeneration;
    const requestedEpoch = modelProfileSupportEpoch;
    const getSupport = activePort.getModelProfileSupport;
    if (getSupport === undefined) {
      setModelProfileSupport({ status: "idle" });
      return;
    }
    let current = true;
    setModelProfileSupport({ status: "loading", workspaceId, generation });
    void getSupport(workspaceId)
      .then((result) => {
        if (
          !current ||
          requestedEpoch !== modelProfileSupportEpochRef.current ||
          !isCurrentWorkspaceContext(workspaceId, generation)
        )
          return;
        const validated = parseModelProfileSupportResult(result, workspaceId);
        setModelProfileSupport({ status: "ready", workspaceId, generation, result: validated });
      })
      .catch(() => {
        if (
          !current ||
          requestedEpoch !== modelProfileSupportEpochRef.current ||
          !isCurrentWorkspaceContext(workspaceId, generation)
        )
          return;
        setModelProfileSupport({ status: "unavailable", workspaceId, generation });
      });
    return () => {
      current = false;
    };
  }, [
    activePort,
    activeWorkspaceId,
    isCurrentWorkspaceContext,
    modelProfileSupportEpoch,
    workspaceGeneration,
  ]);
  useEffect(() => {
    const readSaved = activePort.readSavedModelProfiles;
    if (activeWorkspaceId === null || readSaved === undefined) {
      setSavedModelProfiles({ status: "idle" });
      return;
    }
    const workspaceId = activeWorkspaceId;
    const generation = workspaceGeneration;
    let current = true;
    setSavedModelProfiles({ status: "loading", workspaceId, generation });
    void loadSavedModelProfilesState(activePort, workspaceId, generation).then((loaded) => {
      if (!current || !isCurrentWorkspaceContext(workspaceId, generation)) return;
      setSavedModelProfiles(loaded);
      const fromSaved = appliedSelectionFromSaved(loaded);
      if (fromSaved === null) return;
      // The saved pair is what new runs use, so the dialog starts from it instead of the legacy
      // path; a pair applied while this was loading stays.
      setAppliedModelProfiles((existing) =>
        existing?.workspaceId === workspaceId && existing.generation === generation
          ? existing
          : fromSaved,
      );
    });
    return () => {
      current = false;
    };
  }, [activePort, activeWorkspaceId, isCurrentWorkspaceContext, workspaceGeneration]);
  useEffect(() => {
    if (
      appliedModelProfiles !== null &&
      (appliedModelProfiles.workspaceId !== activeWorkspaceId ||
        appliedModelProfiles.generation !== workspaceGeneration)
    ) {
      setAppliedModelProfiles(null);
    }
  }, [activeWorkspaceId, appliedModelProfiles, workspaceGeneration]);
  const profileCapabilities = hasCanonicalCandidateProfileCapabilities(activePort)
    ? activePort
    : null;
  // Read once the review has findings to correct from, then kept for the visit (#3869).
  const reviewAccomplishments = useReviewAccomplishments(
    profileCapabilities,
    state?.workspaceId,
    state !== null && state.artifact.sections.length > 0,
  );
  const selectedCandidateProfile =
    state !== null && candidateProfileSelection?.workspaceId === state.workspaceId
      ? candidateProfileSelection.profile
      : null;
  const selectedModelProfiles =
    state !== null &&
    appliedModelProfiles?.workspaceId === state.workspaceId &&
    appliedModelProfiles.generation === workspaceGeneration
      ? appliedModelProfiles
      : null;
  const modelProfileNotice =
    state === null
      ? null
      : savedModelProfilesNotice(savedModelProfiles, state.workspaceId, workspaceGeneration);
  const modelProfileWarningText =
    state === null
      ? null
      : modelProfileWarning(
          selectedModelProfiles,
          savedModelProfiles,
          state.workspaceId,
          workspaceGeneration,
        );
  const candidateProfileStartReason = candidateProfileStartDisabledReason(
    profileCapabilities !== null &&
      state !== null &&
      (state.state === "collecting" || state.state === "stopped"),
    selectedCandidateProfile,
    knowledgePending,
    profilePendingForActiveWorkspace,
  );
  const loadedApplicationPair =
    loadedApplicationId === null ? null : (applicationPairs[loadedApplicationId] ?? null);
  // A loaded application with its own pair runs with that pair, whatever the workspace applied.
  const runModelProfiles: AppliedModelProfileSelection | null =
    loadedApplicationPair !== null && state !== null
      ? {
          workspaceId: state.workspaceId,
          generation: workspaceGeneration,
          refs: loadedApplicationPair,
        }
      : selectedModelProfiles;
  const modelProfileStartReason =
    runModelProfiles === null || state === null
      ? null
      : modelProfileStartDisabledReason(
          runModelProfiles,
          state.workspaceId,
          workspaceGeneration,
          modelProfileSupport,
          state.providerTransmissionPreflight,
        );
  const profileStartDisabledReason = candidateProfileStartReason ?? modelProfileStartReason;
  const readyModelProfileSupport =
    state === null
      ? null
      : modelProfileSupportForContext(modelProfileSupport, state.workspaceId, workspaceGeneration);
  const onCandidateProfileSelectionChange = useCallback(
    (selection: CandidateProfileSelection | null) => {
      setCandidateProfileSelection(
        selection === null || state === null
          ? null
          : { workspaceId: state.workspaceId, profile: selection },
      );
    },
    [state],
  );

  useEffect(() => {
    let active = true;
    const requestedWorkspaceId = activeWorkspaceIdRef.current;
    const requestedGeneration = contextGenerationRef.current;
    const requestIsCurrent = () =>
      contextGenerationRef.current === requestedGeneration &&
      activeWorkspaceIdRef.current === requestedWorkspaceId;
    void activePort
      .load()
      .then((loaded) => {
        if (!active || !requestIsCurrent()) return;
        if (requestedWorkspaceId !== null && loaded.workspaceId !== requestedWorkspaceId) {
          return;
        }
        activeWorkspaceIdRef.current = loaded.workspaceId;
        setState(loaded);
      })
      .catch((reason: unknown) => {
        if (!active || !requestIsCurrent()) return;
        if (requestedWorkspaceId !== null) {
          if (enterWorkspaceRecovery(requestedWorkspaceId, requestedGeneration, reason)) return;
          setImportError(
            reason instanceof Error ? reason.message : t`The review workspace could not load.`,
          );
          return;
        }
        if (isNoWorkspaceRefusal(reason)) {
          setNoWorkspaceOpen(true);
          return;
        }
        setError(
          reason instanceof Error ? reason.message : t`The review workspace could not load.`,
        );
      });
    return () => {
      active = false;
    };
  }, [activePort, enterWorkspaceRecovery]);

  useEffect(() => {
    if (activeExecutionStatus !== "running" || activeWorkspaceId === null) return;
    const workspaceId = activeWorkspaceId;
    const generation = contextGenerationRef.current;
    let active = true;
    let loading = false;
    const refresh = async () => {
      if (loading) return;
      loading = true;
      try {
        const loaded = await activePort.load();
        if (
          active &&
          isCurrentWorkspaceContext(workspaceId, generation) &&
          loaded.workspaceId === workspaceId
        ) {
          setState(loaded);
          // Clear only this refresh's own failure, so an action's error stays readable.
          const refreshFailure = refreshFailureRef.current;
          refreshFailureRef.current = null;
          if (refreshFailure !== null) {
            setImportError((current) => (current === refreshFailure ? null : current));
          }
        }
      } catch (reason: unknown) {
        if (!active || !isCurrentWorkspaceContext(workspaceId, generation)) return;
        if (enterWorkspaceRecovery(workspaceId, generation, reason)) return;
        const message =
          reason instanceof Error ? reason.message : t`Review progress could not be refreshed.`;
        refreshFailureRef.current = message;
        setImportError(message);
      } finally {
        loading = false;
      }
    };
    const interval = window.setInterval(() => void refresh(), runRefreshIntervalMs);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [
    activePort,
    activeExecutionStatus,
    activeWorkspaceId,
    enterWorkspaceRecovery,
    isCurrentWorkspaceContext,
  ]);

  const onAction = (action: ReviewAction) => {
    if (state === null) return;
    const workspaceId = state.workspaceId;
    const generation = workspaceGeneration;
    if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
    if (action.type === "start" && knowledgePendingRef.current) {
      setImportError(candidateKnowledgePendingBlockerMessage());
      return;
    }
    if (action.type === "start" && profileStartDisabledReason !== null) {
      setImportError(profileStartDisabledReason);
      return;
    }
    const withCandidateProfile = reviewActionWithCandidateProfile(action, selectedCandidateProfile);
    const dispatchedAction = reviewActionWithModelProfiles(
      withCandidateProfile,
      runModelProfiles?.refs ?? null,
    );
    setImportError(null);
    reviewActionDispatcher.dispatch(dispatchedAction, async () => {
      try {
        const next = await activePort.dispatch(state, dispatchedAction);
        if (
          isCurrentWorkspaceContext(workspaceId, generation) &&
          next.workspaceId === workspaceId
        ) {
          setState(next);
        }
      } catch (reason: unknown) {
        if (enterWorkspaceRecovery(workspaceId, generation, reason)) return;
        if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
        setImportError(
          reason instanceof Error ? reason.message : t`The review action could not be completed.`,
        );
        // The run may have moved on since the screen was read, for example when Autopilot
        // started the next round: show it as the server now holds it.
        reloadOpenReview();
      }
    });
  };

  const openRunPort = activePort.openRun;
  /** Opens an earlier run of the application read-only, or the latest run again with `null`. */
  const onOpenRun =
    openRunPort === undefined
      ? undefined
      : (runId: string | null) => {
          if (state === null) return;
          const workspaceId = state.workspaceId;
          const generation = workspaceGeneration;
          if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
          setImportError(null);
          void openRunPort(runId)
            .then((loaded) => {
              if (
                isCurrentWorkspaceContext(workspaceId, generation) &&
                loaded.workspaceId === workspaceId
              ) {
                setState(loaded);
              }
            })
            .catch((reason: unknown) => {
              if (enterWorkspaceRecovery(workspaceId, generation, reason)) return;
              if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
              setImportError(messageOf(reason, t`The run could not be opened.`));
            });
        };

  const chooseRunPort = activePort.chooseRun;
  /**
   * Uses a run's draft for the application's approval and export, then opens that run. A failure
   * rejects, so the comparison's confirm can say why.
   */
  const onChooseRun =
    chooseRunPort === undefined
      ? undefined
      : async (runId: string, reason: string | null): Promise<void> => {
          if (state === null) return;
          const workspaceId = state.workspaceId;
          const generation = workspaceGeneration;
          if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
          setImportError(null);
          try {
            const loaded = await chooseRunPort(workspaceId, runId, reason);
            if (
              isCurrentWorkspaceContext(workspaceId, generation) &&
              loaded.workspaceId === workspaceId
            ) {
              setState(loaded);
            }
          } catch (reason: unknown) {
            if (enterWorkspaceRecovery(workspaceId, generation, reason)) return;
            throw new Error(messageOf(reason, t`The run could not be chosen.`));
          }
        };

  const onKnowledgePendingChange = (workspaceId: string, generation: number, pending: boolean) => {
    if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
    knowledgePendingRef.current = pending;
    setKnowledgePending(pending);
  };

  const onKnowledgeSelectionSaved = async (
    workspaceId: string,
    generation: number,
  ): Promise<boolean> => {
    if (!isCurrentWorkspaceContext(workspaceId, generation)) return false;
    setCandidateProfileSelection((current) =>
      current?.workspaceId === workspaceId ? null : current,
    );
    setProfileResetEpoch((current) => current + 1);
    let loaded: ReviewScreenState;
    try {
      loaded = await activePort.load();
    } catch (reason: unknown) {
      if (!isCurrentWorkspaceContext(workspaceId, generation)) return false;
      enterWorkspaceRecovery(workspaceId, generation, reason);
      throw reason;
    }
    if (!isCurrentWorkspaceContext(workspaceId, generation)) return false;
    if (loaded.workspaceId !== workspaceId) {
      throw new Error("The active workspace changed while refreshing knowledge selection.");
    }
    setState(loaded);
    setKnowledgeRevision((current) => current + 1);
    return true;
  };

  const onBulkFindingDecision = (
    findingIds: readonly string[],
    decision: BulkFindingDecision,
    rationale?: string,
  ) => {
    const firstFindingId = findingIds[0];
    if (state === null || firstFindingId === undefined) return;
    const workspaceId = state.workspaceId;
    const generation = workspaceGeneration;
    if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
    setImportError(null);
    setPendingBulkFindingCount(findingIds.length);
    const pendingAction: ReviewAction = {
      type: "finding-decision",
      findingId: firstFindingId,
      decision,
      ...(rationale === undefined ? {} : { rationale }),
    };
    const started = reviewActionDispatcher.dispatch(pendingAction, async () => {
      try {
        await dispatchFindingDecisions(
          state,
          findingIds,
          decision,
          async (currentState, action) => {
            if (!isCurrentWorkspaceContext(workspaceId, generation)) {
              throw new Error("Workspace context changed before all finding decisions were saved.");
            }
            return activePort.dispatch(currentState, action);
          },
          (next) => {
            if (
              isCurrentWorkspaceContext(workspaceId, generation) &&
              next.workspaceId === workspaceId
            ) {
              setState(next);
            }
          },
          rationale,
        );
      } catch (reason: unknown) {
        if (enterWorkspaceRecovery(workspaceId, generation, reason)) return;
        if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
        setImportError(
          reason instanceof Error
            ? reason.message
            : t`The finding decisions could not be completed.`,
        );
      } finally {
        if (isCurrentWorkspaceContext(workspaceId, generation)) setPendingBulkFindingCount(null);
      }
    });
    if (!started) setPendingBulkFindingCount(null);
  };

  useEffect(() => {
    if (pendingReviewAction === null) return;
    const interval = window.setInterval(reviewActionDispatcher.updateElapsed, 1_000);
    return () => window.clearInterval(interval);
  }, [pendingReviewAction, reviewActionDispatcher]);

  const setupFormVisible = editingModels;
  const listModels = activePort.listModels;
  const previewIndependence = activePort.previewIndependence;
  const localEndpointNamed = draft.localEndpoint.trim() !== "";
  const authorCompany = draft.authorCompany;
  const criticCompany = draft.criticCompany;
  const authorModel = draft.authorModel.trim();
  const criticModel = draft.criticModel.trim();

  const modelSettingsDisabled =
    busy ||
    knowledgePending ||
    profilePendingForActiveWorkspace ||
    pendingReviewAction !== null ||
    state?.execution.status === "running";
  // A running review blocks only what changes its own application: runs execute on the server,
  // which already caps how many run at once, so Home stays usable meanwhile.
  const homeActionsDisabled =
    busy || knowledgePending || profilePendingForActiveWorkspace || pendingReviewAction !== null;
  const modelSettingsDisabledReason =
    state?.execution.status === "running"
      ? t`Stop the review before changing models.`
      : t`Wait for the current workspace operation to finish before changing models.`;

  const leaveFor = (to: WorkspaceView) => {
    const from = navigationRef.current.view;
    setImportError((current) => pageErrorAfterMove(current, from, to));
    openPage(to);
  };
  const goHome = () => leaveFor(homeView);
  const openApplicationsScreen = () => leaveFor(applicationsView);
  const openSettingsScreen = () => leaveFor(settingsView);
  const openProfileScreen = () => {
    setLedgerNearText(null);
    leaveFor(profileView);
  };
  const openAccomplishmentsNear = (line: string) => {
    setLedgerNearText(line);
    leaveFor(profileView);
  };
  const openEvidenceScreen = () => leaveFor(evidenceView);

  /**
   * Shows one application. The application the window still holds opens as it was left; any other
   * is scoped and loads its latest run, or its empty setup.
   */
  const showApplication = (
    applicationId: string,
    move: (current: PageNavigation) => PageNavigation,
    openRunId?: string,
    reload = false,
  ) => {
    if (state === null) return;
    const workspaceId = state.workspaceId;
    const generation = workspaceGeneration;
    if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
    setImportError(null);
    if (loadedApplicationId === applicationId && !reload) {
      setNavigation(move);
      return;
    }
    activePort.selectApplication?.(applicationId, openRunId);
    setLoadedApplicationId(null);
    setNavigation(move);
    void activePort
      .load()
      .then((loaded) => {
        if (
          !isCurrentWorkspaceContext(workspaceId, generation) ||
          loaded.workspaceId !== workspaceId
        ) {
          return;
        }
        setState(loaded);
        setLoadedApplicationId(applicationId);
      })
      .catch((reason: unknown) => {
        if (enterWorkspaceRecovery(workspaceId, generation, reason)) return;
        if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
        setNavigation((current) => navigateTo(current, homeView));
        setImportError(messageOf(reason, t`The application could not be opened.`));
      });
  };

  const openApplication = (application: ApplicationSummaryView) => {
    rememberApplicationPair(application);
    // An application whose chosen run is not the latest opens on the chosen run.
    showApplication(
      application.id,
      (current) => navigateTo(current, applicationView(application.id, application.name)),
      applicationRunToOpen(application),
    );
  };

  // What an agent, the service or the person's other tabs did, read while the tab is visible
  // (#3560, #3776): a notice for each agent or service change, Home's list read again, and the open
  // review reloaded when its run changes or its application gets a new run.
  const [activityNotices, setActivityNotices] = useState<readonly ActivityNotice[]>([]);
  const [activityRevision, setActivityRevision] = useState(0);
  const openRunId = state?.runId ?? null;
  const reloadOpenReview = () => {
    if (state === null) return;
    const workspaceId = state.workspaceId;
    const generation = contextGenerationRef.current;
    void activePort
      .load()
      .then((loaded) => {
        if (
          isCurrentWorkspaceContext(workspaceId, generation) &&
          loaded.workspaceId === workspaceId
        ) {
          setState(loaded);
        }
      })
      .catch(() => {
        // The run's own refresh and the next activity read try again.
      });
  };
  // With browser notifications on (#3561), a hidden tab reads too and tells the system.
  const [browserNotices] = useBrowserNotices();
  const showEverything = useShowEverything();
  const hostSettings = useHostSettings();
  useWorkspaceActivity(
    activePort.activityFeed?.read,
    activeWorkspaceId,
    (events) => {
      const added = noticesForActivity(events, {
        applicationName: (applicationId) => applicationSummaries[applicationId]?.name ?? null,
        applicationOfRun: (runId) => (runId === openRunId ? loadedApplicationId : null),
      });
      // No toast about the review the person is looking at: it reloads and shows the change.
      const reviewInSight = view.kind === "application" && !pageOutOfSight();
      const toShow = noticesToShow(added, reviewInSight ? openRunId : null);
      setActivityNotices((current) => withNotices(current, toShow));
      setActivityRevision((current) => current + 1);
      if (activityTouchesRun(events, openRunId, loadedApplicationId)) reloadOpenReview();
      if (pageOutOfSight()) sendBrowserNotices(added, openActivityNotice);
    },
    browserNotices === "on",
  );
  const dismissActivityNotice = (key: string) =>
    setActivityNotices((current) => current.filter((notice) => notice.key !== key));
  /** Opens a notice's application on its run, reading the list when the screen has not yet. */
  const openActivityNotice = (notice: Pick<ActivityNotice, "applicationId" | "runId">) => {
    const { applicationId, runId } = notice;
    if (applicationId === null) {
      setNavigation((current) => navigateTo(current, homeView));
      return;
    }
    const open = (summary: ApplicationSummaryView) => {
      rememberApplicationPair(summary);
      const run = runId ?? applicationRunToOpen(summary);
      showApplication(
        applicationId,
        (current) => navigateTo(current, applicationView(summary.id, summary.name)),
        run,
        run !== undefined && run !== openRunId,
      );
    };
    const known = applicationSummaries[applicationId];
    if (known !== undefined) {
      open(known);
      return;
    }
    const list = activePort.listApplications;
    if (state === null || list === undefined) return;
    void list(state.workspaceId)
      .then((applications) => {
        const found = applications.find((application) => application.id === applicationId);
        if (found !== undefined) open(found);
      })
      .catch((reason: unknown) =>
        setImportError(messageOf(reason, t`The application could not be opened.`)),
      );
  };

  // A linked review opens over Home, so Back returns there.
  const startReviewAsked = useRef(false);
  const openStartReview = useRef(openActivityNotice);
  openStartReview.current = openActivityNotice;
  useEffect(() => {
    if (findStartReview === undefined || activeWorkspaceId === null) return;
    if (startReviewAsked.current) return;
    startReviewAsked.current = true;
    void findStartReview().then((review) => {
      if (review === undefined) {
        setImportError(t`The review in your link was not found. Look for it in Applications.`);
      } else openStartReview.current(review);
    });
  }, [findStartReview, activeWorkspaceId]);

  /** Shows an application's new name on its page, on the Back trail and in the nudge. */
  const onApplicationRenamed = (application: ApplicationSummaryView) => {
    rememberApplicationPair(application);
    setNavigation((current) => renameApplicationPage(current, application.id, application.name));
  };

  const renameApplicationPort = activePort.renameApplication;
  /** Renames an application from its page; rejects with the message to show. */
  const renameApplication =
    renameApplicationPort === undefined
      ? undefined
      : async (applicationId: string, name: string): Promise<void> => {
          if (state === null) return;
          const workspaceId = state.workspaceId;
          const generation = workspaceGeneration;
          const renamed = await renameApplicationPort(workspaceId, applicationId, name);
          if (isCurrentWorkspaceContext(workspaceId, generation)) onApplicationRenamed(renamed);
        };

  /** Returns to the previous page; an application no longer loaded is loaded again. */
  const goBackPage = () => {
    const target = backTarget(navigationRef.current);
    if (target === null) return;
    if (target.kind === "application") showApplication(target.applicationId, goBack);
    else {
      const from = navigationRef.current.view;
      setImportError((current) => pageErrorAfterMove(current, from, target));
      setNavigation(goBack);
    }
  };

  /**
   * Sets or clears the loaded application's own pair, then reloads the window's state so the
   * provider readiness, the data-sent preflight and the start confirmation follow the pair.
   * Rejects with the message to show.
   */
  const setLoadedApplicationModels = async (
    applicationId: string,
    pair: ApplicationModelProfilesView | null,
  ): Promise<void> => {
    const setModels = activePort.setApplicationModels;
    if (state === null || setModels === undefined) return;
    const workspaceId = state.workspaceId;
    const generation = workspaceGeneration;
    const updated = await setModels(workspaceId, applicationId, pair);
    if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
    rememberApplicationPair(updated);
    try {
      const loaded = await activePort.load();
      if (
        isCurrentWorkspaceContext(workspaceId, generation) &&
        loaded.workspaceId === workspaceId
      ) {
        setState(loaded);
      }
    } catch (reason: unknown) {
      enterWorkspaceRecovery(workspaceId, generation, reason);
    }
  };

  /** Sets or clears the loaded application's own language; rejects with the message to show. */
  const setLoadedApplicationLanguage = async (
    applicationId: string,
    language: string | null,
  ): Promise<void> => {
    const setLanguage = activePort.setApplicationLanguage;
    if (state === null || setLanguage === undefined) return;
    const workspaceId = state.workspaceId;
    const generation = workspaceGeneration;
    const updated = await setLanguage(workspaceId, applicationId, language);
    if (isCurrentWorkspaceContext(workspaceId, generation)) rememberApplicationPair(updated);
  };

  /** The pair the next run uses: the loaded application's own, or the workspace's. */
  const runPairSummary = (current: ReviewScreenState) => (
    <WorkspaceModelSummary
      title={
        loadedApplicationPair === null
          ? t`Configured model pair`
          : t`Model pair for this application`
      }
      author={current.providerTransmissionPreflight.author}
      critic={current.providerTransmissionPreflight.critic}
      appliedProfiles={runModelProfiles?.refs ?? null}
      profileWarning={loadedApplicationPair === null ? modelProfileWarningText : null}
    />
  );

  const prepareModelEditorDraft = (workspace: ReviewScreenState) => {
    const settings = workspaceModelSettingsDraft(workspace);
    setDraft((current) => workspaceModelEditorDraftFromState(current, workspace));
    setModelFilters({
      author: { company: settings.authorCompany, text: "" },
      critic: { company: settings.criticCompany, text: "" },
    });
    setTypingOwnModel({ author: false, critic: false });
    requestedCompanies.current.clear();
    setDiscovery({
      anthropic: { status: "idle" },
      openai: { status: "idle" },
      zai: { status: "idle" },
      google: { status: "idle" },
      mistral: { status: "idle" },
      local: { status: "idle" },
    });
    setPreview({ status: "idle" });
    setModelEditorMode("profiles");
    setModelSettingsError(null);
  };

  const openModelSettings = () => {
    if (state === null || activePort.configureModels === undefined || modelSettingsDisabled) return;
    try {
      prepareModelEditorDraft(
        workspaceScopedState(state, loadedApplicationPair, selectedModelProfiles?.refs ?? null),
      );
      setModelEditorFromCreation(false);
      setEditingModels(true);
    } catch {
      setModelSettingsError(t`The current model settings are unavailable.`);
    }
  };

  const saveModelSettings = async () => {
    if (state === null || activePort.configureModels === undefined || modelSettingsDisabled) return;
    const blocker = workspaceModelSettingsBlocker(draft, preview);
    const selection = workspaceModelSettingsInput(draft, preview);
    if (blocker !== null || selection === null) {
      setModelSettingsError(
        blocker ?? t`Model settings could not be saved. Check both model ids and try again.`,
      );
      return;
    }
    const workspaceId = state.workspaceId;
    const generation = workspaceGeneration;
    if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
    setBusy(true);
    setModelSettingsError(null);
    try {
      const loaded = await activePort.configureModels(workspaceId, selection);
      if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
      if (loaded.workspaceId !== workspaceId) {
        setModelSettingsError(workspaceModelSettingsFailureMessage());
        return;
      }
      if (
        workspaceModelSettingsNeedsFreshAcknowledgement(
          state.providerTransmissionPreflight,
          loaded.providerTransmissionPreflight,
        )
      ) {
        setModelSettingsError(
          t`The updated models require a new provider-transmission acknowledgement. Reload the workspace and try again.`,
        );
        return;
      }
      setState(loaded);
      setAppliedModelProfiles(null);
      // Choosing custom models leaves the legacy path: drop the saved pair so new runs do not
      // attach profiles that were chosen for other models.
      if (activePort.saveModelProfiles !== undefined) {
        let cleared: SavedModelProfilesResult;
        try {
          cleared = await clearSavedModelProfiles(activePort, workspaceId);
        } catch {
          if (isCurrentWorkspaceContext(workspaceId, generation)) {
            setModelSettingsError(
              t`The models were saved, but the previously saved profile pair could not be cleared. Try saving again.`,
            );
          }
          return;
        }
        if (!isCurrentWorkspaceContext(workspaceId, generation)) return;
        setSavedModelProfiles({ status: "ready", workspaceId, generation, result: cleared });
      }
      setModelEditorFromCreation(false);
      setEditingModels(false);
    } catch {
      if (isCurrentWorkspaceContext(workspaceId, generation)) {
        setModelSettingsError(workspaceModelSettingsFailureMessage());
      }
    } finally {
      if (isCurrentWorkspaceContext(workspaceId, generation)) setBusy(false);
    }
  };

  /** A preset chosen in the start confirmation, such as one the plan allows (#2864). */
  const applyModelPresetById = async (presetId: string): Promise<boolean> => {
    const preset = modelProfilePresets.find(({ id }) => id === presetId);
    if (preset === undefined) return false;
    // On an application of its own, the choice is that application's pair: the account's
    // default pair stays for every other application (#3670).
    const pair = applicationPairForValue(presetId);
    if (
      loadedApplicationId !== null &&
      pair !== null &&
      pair !== undefined &&
      activePort.setApplicationModels !== undefined &&
      applicationSummaries[loadedApplicationId]?.isDefault === false
    ) {
      await setLoadedApplicationModels(loadedApplicationId, pair);
      return true;
    }
    return applyModelProfiles({ author: preset.author, critic: preset.critic });
  };

  const applyModelProfiles = async (references: ModelProfileReferences): Promise<boolean> => {
    if (
      state === null ||
      activePort.configureModels === undefined ||
      activePort.getModelProfileSupport === undefined ||
      modelSettingsDisabled
    ) {
      return false;
    }
    const workspaceId = state.workspaceId;
    const generation = workspaceGeneration;
    if (!isCurrentWorkspaceContext(workspaceId, generation)) return false;
    const support = modelProfileSupport;
    if (
      support.status !== "ready" ||
      support.workspaceId !== workspaceId ||
      support.generation !== generation
    ) {
      throw new Error(modelProfileSupportUnavailableMessage());
    }
    const author = modelProfileEntryForReference(references.author, "author");
    const critic = modelProfileEntryForReference(references.critic, "critic");
    if (
      author === undefined ||
      critic === undefined ||
      !modelProfileRouteIsSupported(references.author, support.result) ||
      !modelProfileRouteIsSupported(references.critic, support.result)
    ) {
      throw new Error(modelProfileNotSupportedMessage());
    }
    const selection = workspaceModelsForProfileReferences(references, modelProfileCatalog);
    if (selection === null) throw new Error("The selected profile pair is unavailable.");
    setBusy(true);
    try {
      const loaded = await activePort.configureModels(workspaceId, selection);
      if (!isCurrentWorkspaceContext(workspaceId, generation)) return false;
      if (
        loaded.workspaceId !== workspaceId ||
        !profileReferencesMatchPreflight(references, loaded.providerTransmissionPreflight)
      ) {
        throw new Error("The saved workspace pair did not match the selected profiles.");
      }
      if (
        workspaceModelSettingsNeedsFreshAcknowledgement(
          state.providerTransmissionPreflight,
          loaded.providerTransmissionPreflight,
        )
      ) {
        throw new Error("The updated models require a new provider-transmission acknowledgement.");
      }
      setState(loaded);
      if (activePort.saveModelProfiles !== undefined) {
        // The pair counts as applied only once it is saved: it is what later runs and a
        // reopened workspace will use, so a failed save must not look like success.
        const saved = await saveAppliedModelProfiles(activePort, workspaceId, references);
        if (!isCurrentWorkspaceContext(workspaceId, generation)) return false;
        setSavedModelProfiles({ status: "ready", workspaceId, generation, result: saved });
      }
      setAppliedModelProfiles({
        workspaceId,
        generation,
        refs: {
          author: { ...references.author },
          critic: { ...references.critic },
        },
      });
      setImportError(null);
      return true;
    } finally {
      if (isCurrentWorkspaceContext(workspaceId, generation)) setBusy(false);
    }
  };

  /**
   * Discover model ids only while the unified model editor is open.
   *
   * Discovery is a convenience: a company whose list cannot be fetched falls
   * back to a typed model id and says why, and nothing here can stop a
   * workspace being created. `local` is skipped once an endpoint is named,
   * because the host can only ask the endpoint an open workspace configured
   * and this workspace does not exist yet.
   */
  useEffect(() => {
    if (!setupFormVisible) return;
    let active = true;
    for (const company of new Set<ModelCompany>([authorCompany, criticCompany])) {
      if (company === "local" && localEndpointNamed) continue;
      if (requestedCompanies.current.has(company)) continue;
      requestedCompanies.current.add(company);
      if (listModels === undefined) {
        setDiscovery((current) => ({
          ...current,
          [company]: {
            status: "unavailable",
            reason: t`This host does not offer model discovery.`,
          },
        }));
        continue;
      }
      setDiscovery((current) => ({ ...current, [company]: { status: "loading" } }));
      void listModels(company)
        .then((result) => {
          if (!active) return;
          setDiscovery((current) => ({
            ...current,
            [company]: {
              status: "ready",
              models: result.models.map((model) => model.id),
              source: result.source,
              truncated: result.truncated,
            },
          }));
        })
        .catch((reason: unknown) => {
          if (!active) return;
          setDiscovery((current) => ({
            ...current,
            [company]: {
              status: "unavailable",
              reason: messageOf(reason, t`The provider could not be reached.`),
            },
          }));
        });
    }
    return () => {
      active = false;
    };
  }, [setupFormVisible, listModels, authorCompany, criticCompany, localEndpointNamed]);

  /**
   * Ask the domain what this pairing would record, every time it changes.
   *
   * The verdict is never worked out here. A renderer that compared companies
   * or lineages itself would keep reporting the old rule after the rule moved,
   * which is exactly the defect the trust strip was corrected for.
   */
  useEffect(() => {
    if (!setupFormVisible) return;
    if (authorModel === "" || criticModel === "") {
      setPreview({ status: "idle" });
      return;
    }
    if (previewIndependence === undefined) {
      setPreview({
        status: "unavailable",
        reason: t`This host cannot check the current model pairing.`,
      });
      return;
    }
    let active = true;
    setPreview({ status: "loading" });
    const timer = window.setTimeout(() => {
      void previewIndependence(
        { company: authorCompany, modelId: authorModel },
        { company: criticCompany, modelId: criticModel },
      )
        .then((result) => {
          if (active) setPreview({ status: "ready", result });
        })
        .catch((reason: unknown) => {
          if (!active) return;
          setPreview({
            status: "unavailable",
            reason: messageOf(reason, t`The independence check could not be completed.`),
          });
        });
    }, independencePreviewDebounceMs);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    setupFormVisible,
    previewIndependence,
    authorCompany,
    authorModel,
    criticCompany,
    criticModel,
  ]);

  if (workspaceRecoveryRequired) {
    return <WorkspaceRecovery errorMessage={workspaceRecoveryError} />;
  }

  if ((error !== null || (state === null && noWorkspaceOpen)) && !editingModels) {
    return (
      <main className="boot-shell">
        <section className="panel boot-panel boot-panel-setup">
          <div className="boot-brand">
            <BrandMark />
            <span className="brand-name">{t`Redakloop`}</span>
            <ThemeToggle />
          </div>
          <WorkspaceStartIntro error={error} />
        </section>
      </main>
    );
  }
  if (state === null) {
    return (
      <main className="boot-shell">
        <section className="panel boot-panel boot-panel-quiet">
          <div className="boot-brand">
            <BrandMark />
            <span className="brand-name">{t`Redakloop`}</span>
            <ThemeToggle />
          </div>
          <p
            className="boot-loading"
            role="status"
            aria-live="polite"
          >{t`Loading local review workspace…`}</p>
        </section>
      </main>
    );
  }

  // The model editor covers the workspace pages rather than replacing them, so they keep their
  // state for when it closes.
  const modelEditorScreen = !editingModels ? null : (
    <main className="boot-shell model-editor-shell">
      <section className="panel boot-panel model-editor-panel">
        <div className="boot-brand">
          <BrandMark />
          <span className="brand-name">{t`Redakloop`}</span>
          <ThemeToggle />
        </div>
        <p className="eyebrow">{t`Settings`}</p>
        <h1>
          {modelEditorFromCreation ? t`Choose models for new runs` : t`Change models for new runs`}
        </h1>
        <p>
          {modelEditorFromCreation
            ? t`Apply a preset or save custom destinations. Cancel leaves the workspace's configured pair unchanged.`
            : t`Existing run records stay unchanged. New runs will use the saved model pair.`}
        </p>
        <ModelEditorSummary
          {...workspacePairSides(state, loadedApplicationPair, selectedModelProfiles?.refs ?? null)}
          // Models that match a preset are named after it, saved pair or not (#1834).
          applied={
            selectedModelProfiles?.refs ??
            presetReferencesMatchingPreflight(state.providerTransmissionPreflight)
          }
          support={
            readyModelProfileSupport?.status === "ready"
              ? readyModelProfileSupport.result
              : undefined
          }
        />
        <fieldset className="model-editor-mode">
          <legend>{t`How to choose models`}</legend>
          <div className="view-toggle">
            <button
              className="view-toggle-option"
              type="button"
              aria-pressed={modelEditorMode === "profiles"}
              disabled={modelSettingsDisabled}
              onClick={() => setModelEditorMode("profiles")}
            >{t`Presets`}</button>
            <button
              className="view-toggle-option"
              type="button"
              aria-pressed={modelEditorMode === "custom"}
              disabled={modelSettingsDisabled}
              onClick={() => setModelEditorMode("custom")}
            >{t`Custom`}</button>
          </div>
        </fieldset>
        {modelEditorMode === "profiles" &&
        activePort.configureModels !== undefined &&
        activePort.getModelProfileSupport !== undefined ? (
          <ModelProfilePicker
            key={`${state.workspaceId}:${workspaceGeneration}`}
            workspaceId={state.workspaceId}
            generation={workspaceGeneration}
            applied={selectedModelProfiles?.refs ?? null}
            matching={presetReferencesMatchingPreflight(state.providerTransmissionPreflight)}
            signInFixed
            savedPairNotice={modelProfileNotice}
            {...(modelEditorFromCreation
              ? {
                  pendingSelectionMessage: t`No profile has been selected for this workspace yet.`,
                }
              : {})}
            support={modelProfileSupport}
            disabled={modelSettingsDisabled}
            onApply={async (references) => {
              const applied = await applyModelProfiles(references);
              if (applied) {
                setModelEditorFromCreation(false);
                setEditingModels(false);
              }
              return applied;
            }}
            onCancel={() => {
              setModelEditorFromCreation(false);
              setEditingModels(false);
            }}
            onRetrySupport={() => setModelProfileSupportEpoch((current) => current + 1)}
            isContextCurrent={isCurrentWorkspaceContext}
          />
        ) : modelEditorMode === "custom" ? (
          <WorkspaceSetupForm
            draft={draft}
            discovery={discovery}
            preview={preview}
            typingOwnModel={typingOwnModel}
            modelFilters={modelFilters}
            busy={modelSettingsDisabled}
            editMode
            errorMessage={modelSettingsError}
            onDraftChange={setDraft}
            onModelFilterChange={(side, filter) =>
              setModelFilters((current) => ({ ...current, [side]: filter }))
            }
            onTypeOwnModel={(side) =>
              setTypingOwnModel((current) => ({ ...current, [side]: true }))
            }
            onSave={() => void saveModelSettings()}
            onCancel={() => {
              setModelEditorFromCreation(false);
              setEditingModels(false);
              setModelSettingsError(null);
            }}
          />
        ) : (
          <p
            className="setup-blocker"
            role="alert"
          >{t`Preset selection is unavailable. Choose Custom to edit the current destinations.`}</p>
        )}
      </section>
    </main>
  );

  const workspaceTitleNode = (
    <WorkspaceTitle key={state.workspaceId} name={state.workspaceName ?? state.workspaceId} />
  );

  const modelSettingsButtonNamed = (label: string) =>
    activePort.configureModels === undefined ? undefined : (
      <button
        className="button button-toolbar"
        type="button"
        disabled={modelSettingsDisabled}
        {...(modelSettingsDisabled ? { title: modelSettingsDisabledReason } : {})}
        onClick={openModelSettings}
      >
        <ModelsIcon />
        {label}
      </button>
    );

  const modelSettingsButton = modelSettingsButtonNamed(t`Settings`);

  const writingPolicyNode =
    activePort.readWritingPolicy === undefined ||
    activePort.saveWritingPolicy === undefined ? undefined : (
      <WritingPolicyEditAction
        key={`${state.workspaceId}:${workspaceGeneration}`}
        workspaceId={state.workspaceId}
        disabled={busy || pendingReviewAction !== null || state.execution.status === "running"}
        readPolicy={activePort.readWritingPolicy}
        history={state.setup.writingPolicyHistory ?? []}
        savePolicy={async (workspaceId, content) => {
          const generation = workspaceGeneration;
          try {
            const loaded = await activePort.saveWritingPolicy?.(workspaceId, content);
            if (
              loaded !== undefined &&
              isCurrentWorkspaceContext(workspaceId, generation) &&
              loaded.workspaceId === workspaceId
            ) {
              setState(loaded);
            }
          } catch (reason: unknown) {
            // A lost workspace sends the person to recovery; anything else is the
            // application's own message about the policy, shown inside the editor.
            if (enterWorkspaceRecovery(workspaceId, generation, reason)) return;
            throw reason;
          }
        }}
      />
    );

  // The menu holds the host's actions; a host without Home has no menu, so its header keeps them.
  const workspaceNavigationNode =
    activePort.listApplications === undefined ? hostActions : undefined;

  const knowledgePanelFor = (embedded: boolean) => (
    <KnowledgeWorkspace
      key={state.workspaceId}
      workspaceId={state.workspaceId}
      capabilities={activePort}
      revision={knowledgeRevision}
      storeFormRequest={storeFormRequest}
      embedded={embedded}
      disabled={
        busy ||
        profilePendingForActiveWorkspace ||
        pendingReviewAction !== null ||
        state.execution.status === "running"
      }
      onPendingChange={(workspaceId, pending) =>
        onKnowledgePendingChange(workspaceId, workspaceGeneration, pending)
      }
      onSelectionSaved={(workspaceId) =>
        onKnowledgeSelectionSaved(workspaceId, workspaceGeneration)
      }
    />
  );
  const knowledgePanel = knowledgePanelFor(false);

  const profilePanel =
    profileCapabilities === null ? null : (
      <fieldset
        disabled={
          knowledgePending ||
          busy ||
          pendingReviewAction !== null ||
          state.execution.status === "running"
        }
        className="profile-knowledge-lock"
      >
        <LedgerNearContext.Provider value={ledgerNear}>
          <ProfileWorkspace
            key={`${state.workspaceId}:${profileResetEpoch}`}
            workspaceId={state.workspaceId}
            capabilities={profileCapabilities}
            selectedProfile={selectedCandidateProfile}
            onSelectionChange={onCandidateProfileSelectionChange}
            onPendingChange={profilePendingChange}
            onGenerationChange={profileGenerationChange}
            evidence={activePort}
            providerCompany={state.providerTransmissionPreflight.author.company}
            fixtureMode={state.setup.fixtureMode}
          />
        </LedgerNearContext.Provider>
      </fieldset>
    );

  // The application screen keeps the combined panels, with the model pair between them.
  const profileAndEvidencePanels = (
    <>
      {knowledgePanel}
      {runPairSummary(state)}
      {profilePanel}
    </>
  );

  const homeAvailable = activePort.listApplications !== undefined;

  const jobRequirementsBinding: JobRequirementsExtractionBinding = {
    workspaceId: state.workspaceId,
    ...(activePort.createOpportunity === undefined
      ? {}
      : { createOpportunity: activePort.createOpportunity }),
    ...(activePort.cancelOpportunityExtraction === undefined
      ? {}
      : { cancelOpportunityExtraction: activePort.cancelOpportunityExtraction }),
    ...(activePort.getOpportunity === undefined
      ? {}
      : { getOpportunity: activePort.getOpportunity }),
    ...(activePort.getLatestOpportunity === undefined
      ? {}
      : { getLatestOpportunity: activePort.getLatestOpportunity }),
    ...(activePort.editOpportunity === undefined
      ? {}
      : { editOpportunity: activePort.editOpportunity }),
    ...(activePort.reviewOpportunity === undefined
      ? {}
      : { reviewOpportunity: activePort.reviewOpportunity }),
    // An application created from an approved job page fetches it when requirements are extracted.
    ...(loadedApplicationId !== null &&
    applicationSummaries[loadedApplicationId]?.jobSourceKind === "approved-url"
      ? { jobFromUrl: true }
      : {}),
    // The reviewed-brief selection lives in the loaded setup state, so reload it.
    onBriefChanged: () => {
      const workspaceId = state.workspaceId;
      const generation = workspaceGeneration;
      void activePort
        .load()
        .then((loaded) => {
          if (
            isCurrentWorkspaceContext(workspaceId, generation) &&
            loaded.workspaceId === workspaceId
          ) {
            setState(loaded);
          }
        })
        .catch(() => undefined);
    },
    writingModel: state.providerTransmissionPreflight.author,
    fixtureMode: state.setup.fixtureMode,
    disabled:
      busy ||
      knowledgePending ||
      profilePendingForActiveWorkspace ||
      pendingReviewAction !== null ||
      state.execution.status === "running",
  };

  // URL intake is shared by the application screen and the Career evidence card.
  const addUrl =
    activePort.addUrl === undefined
      ? undefined
      : (target: "evidence" | "job-description", url: string) => {
          const workspaceId = state.workspaceId;
          if (!isCurrentWorkspaceContext(workspaceId, workspaceGeneration)) return;
          setImportError(null);
          void activePort
            .addUrl?.(target, url)
            .then((loaded) => {
              if (
                isCurrentWorkspaceContext(workspaceId, workspaceGeneration) &&
                loaded.workspaceId === workspaceId
              ) {
                setState(loaded);
              }
            })
            .catch((reason: unknown) => {
              if (enterWorkspaceRecovery(workspaceId, workspaceGeneration, reason)) return;
              if (!isCurrentWorkspaceContext(workspaceId, workspaceGeneration)) return;
              setImportError(
                reason instanceof Error ? reason.message : t`The URL could not be imported.`,
              );
            });
        };

  // Provider authentication is workspace-level, so it is offered on Home. Changing the OpenAI mode
  // also invalidates the model-profile support read, as it did when the application screen owned it.
  /** Asks for a name while the default application still has the one Redakloop derived. */
  const applicationNameNudge = (
    application: Extract<WorkspaceView, { kind: "application" }>,
  ): ReactNode => {
    const summary = applicationSummaries[application.applicationId];
    if (renameApplication === undefined || summary === undefined) return undefined;
    if (!needsApplicationName(summary)) return undefined;
    return (
      <ApplicationNameNudge
        name={application.name}
        suggestedName={summary.suggestedName}
        onRename={(name) => renameApplication(application.applicationId, name)}
        onChooseName={() => setApplicationNameEditRequest((current) => current + 1)}
      />
    );
  };
  /** The review and setup screen, scoped to an application when Home lists them. */
  const reviewWorkspace = (
    application: Extract<WorkspaceView, { kind: "application" }> | null,
  ): ReactNode => (
    <ReviewWorkspace
      state={state}
      onAction={onAction}
      {...(onOpenRun === undefined ? {} : { onOpenRun })}
      {...(onChooseRun === undefined ? {} : { onChooseRun })}
      {...(activePort.loadRunForComparison === undefined
        ? {}
        : { onLoadRunForComparison: activePort.loadRunForComparison })}
      {...(activePort.saveMarkdownFile === undefined
        ? {}
        : { onSaveMarkdownFile: activePort.saveMarkdownFile })}
      exportsDownload={activePort.exportsDownload === true}
      onBulkFindingDecision={onBulkFindingDecision}
      onMarkKnownGaps={(findingIds) =>
        onBulkFindingDecision(findingIds, "overridden", KNOWN_GAP_RATIONALE())
      }
      pendingBulkFindingCount={pendingBulkFindingCount}
      errorMessage={importError}
      pendingReviewAction={pendingReviewAction}
      startDisabledReason={profileStartDisabledReason}
      workspaceTitle={
        application === null ? (
          workspaceTitleNode
        ) : (
          <div className="application-title">
            <ApplicationTitle
              key={application.applicationId}
              name={application.name}
              onRename={
                renameApplication === undefined
                  ? undefined
                  : (name) => renameApplication(application.applicationId, name)
              }
              editRequest={applicationNameEditRequest}
            />
          </div>
        )
      }
      {...(application === null
        ? {}
        : {
            applicationNaming:
              renameApplication === undefined
                ? undefined
                : {
                    name: application.name,
                    onRename: (name) => renameApplication(application.applicationId, name),
                  },
            headerNotice: applicationNameNudge(application),
            afterReview: (
              <HostApplicationPanel
                applicationId={application.applicationId}
                coverLetterKit={activePort.coverLetterKit}
              />
            ),
            startApplicationId: application.applicationId,
            applicationName: application.name,
            ...(activePort.setApplicationModels === undefined ||
            applicationSummaries[application.applicationId]?.isDefault !== false
              ? {}
              : {
                  modelPairChoice: (disabled: boolean) => (
                    // The two controls are neighbours, so each key says which one it is: a shared key
                    // made React repeat them.
                    <ApplicationModelPairControl
                      key={`models-${application.applicationId}`}
                      pair={loadedApplicationPair}
                      workspace={workspacePairSides(
                        state,
                        loadedApplicationPair,
                        selectedModelProfiles?.refs ?? null,
                      )}
                      support={
                        readyModelProfileSupport?.status === "ready"
                          ? readyModelProfileSupport.result
                          : undefined
                      }
                      disabled={disabled || busy}
                      onSave={(pair) => setLoadedApplicationModels(application.applicationId, pair)}
                    />
                  ),
                }),
            ...(activePort.setApplicationLanguage === undefined ||
            applicationSummaries[application.applicationId]?.isDefault !== false
              ? {}
              : {
                  documentLanguageChoice: (disabled: boolean) => (
                    <ApplicationLanguageControl
                      key={`language-${application.applicationId}`}
                      language={applicationSummaries[application.applicationId]?.language ?? null}
                      disabled={disabled || busy}
                      onSave={(language) =>
                        setLoadedApplicationLanguage(application.applicationId, language)
                      }
                    />
                  ),
                }),
            // Back leads the page; the menu beside it holds the other places, Settings included.
            pageNavigation: (
              <div className="page-toolbar-lead">
                <WorkspaceBackButton back={pageBack} />
              </div>
            ),
          })}
      {...(modelSettingsButton === undefined ? {} : { modelSettingsAction: modelSettingsButton })}
      startCandidateProfile={selectedCandidateProfile}
      {...(runModelProfiles === null ? {} : { startModelProfiles: runModelProfiles.refs })}
      {...(modelSettingsButton === undefined || activePort.getModelProfileSupport === undefined
        ? {}
        : { applyModelPreset: applyModelPresetById })}
      {...(activePort.previewStartEvidence === undefined
        ? {}
        : {
            previewStartEvidence: () =>
              activePort.previewStartEvidence?.(
                state.workspaceId,
                runModelProfiles?.refs ?? null,
              ) ?? Promise.resolve(null),
          })}
      {...(writingPolicyNode === undefined ? {} : { writingPolicyAction: writingPolicyNode })}
      workspaceNavigationAction={workspaceNavigationNode}
      profilePanel={
        state.state === "collecting" || state.state === "stopped"
          ? profileAndEvidencePanels
          : undefined
      }
      {...(addUrl === undefined ? {} : { onAddUrl: addUrl })}
      jobRequirements={jobRequirementsBinding}
      {...(activePort.getApplicationJob === undefined
        ? {}
        : { onReadJob: activePort.getApplicationJob })}
      {...(activePort.saveApplicationJobCopy === undefined
        ? {}
        : { onSaveJobCopy: activePort.saveApplicationJobCopy })}
      {...(activePort.replaceApplicationJob === undefined
        ? {}
        : {
            onReplaceJob: async (job: NewApplicationJob) => {
              await activePort.replaceApplicationJob?.(job);
              reloadOpenReview();
            },
          })}
      {...(loadRunTrace === undefined ? {} : { onLoadRunTrace: loadRunTrace })}
      {...(downloadFindingsReport === undefined
        ? {}
        : { onDownloadFindingsReport: downloadFindingsReport })}
      {...(loadTakenOut === undefined ? {} : { onLoadTakenOut: loadTakenOut })}
      {...(loadRunRequirementEvidence === undefined
        ? {}
        : { onLoadRunRequirementEvidence: loadRunRequirementEvidence })}
      {...(homeAvailable ? { onOpenHome: goHome, onOpenSettings: openSettingsScreen } : {})}
      {...(profileCapabilities === null
        ? {}
        : {
            onOpenProfile: openProfileScreen,
            ...(profileCapabilities.ledger === undefined
              ? {}
              : { onOpenAccomplishments: openAccomplishmentsNear }),
            accomplishments: reviewAccomplishments,
          })}
      // The server holds the provider keys (#2866).
      providerSignInReadiness={serverHeldProviderSignIn()}
      {...(homeAvailable && (state.state === "collecting" || state.state === "stopped")
        ? {
            setupSummary: (
              <ApplicationSetupSummary
                key={state.workspaceId}
                workspaceId={state.workspaceId}
                evidenceCapabilities={activePort}
                evidenceRevision={knowledgeRevision}
                legacyEvidenceSourceCount={state.setup.evidenceSourceCount}
                profileCapabilities={activePort}
                selectedProfile={selectedCandidateProfile}
                onSelectProfile={onCandidateProfileSelectionChange}
                applicationPair={loadedApplicationPair}
                writingPolicyStatus={state.setup.writingPolicyStatus}
                disabled={modelSettingsDisabled}
                onManageEvidence={openEvidenceScreen}
                onManageProfile={openProfileScreen}
                onOpenSettings={openSettingsScreen}
              />
            ),
          }
        : {})}
    />
  );

  const pageBack = (() => {
    const target = backTarget(navigation);
    return { label: target === null ? t`Home` : pageLabel(target), onBack: goBackPage };
  })();
  const flowStepHandlers: Partial<Record<CareerFlowStep, () => void>> = {
    evidence: openEvidenceScreen,
    ...(profileCapabilities === null ? {} : { profile: openProfileScreen }),
    applications: openApplicationsScreen,
  };
  const reviewRunning = state.execution.status === "running";
  const homeActivity: HomeActivity =
    profileGenerationForActiveWorkspace !== null ? "profile-generation" : "other";

  const defaultPairSides = workspacePairSides(
    state,
    loadedApplicationPair,
    selectedModelProfiles?.refs ?? null,
  );

  if (!homeAvailable) return modelEditorScreen ?? reviewWorkspace(null);

  // Every page opened since the workspace opened stays mounted, hidden while another is shown, so
  // returning to it finds it as it was left. The shown page comes first in the document.
  const pages: { readonly key: string; readonly active: boolean; readonly node: ReactNode }[] = [];
  if (navigation.visited.includes("home")) {
    pages.push({
      key: "home",
      active: view.kind === homeSection,
      node: (
        <HomeScreen
          workspaceId={state.workspaceId}
          section={homeSection}
          workspaceTitle={workspaceTitleNode}
          profileCapabilities={activePort}
          evidenceCapabilities={activePort}
          evidenceRevision={knowledgeRevision}
          legacyEvidenceSourceCount={state.setup.evidenceSourceCount}
          applicationCapabilities={activePort}
          activityRevision={activityRevision}
          errorMessage={importError}
          disabled={homeActionsDisabled}
          disabledReason={homeActionsBlockedReason(homeActivity)}
          profileGeneration={profileGenerationForActiveWorkspace}
          runningApplicationId={reviewRunning ? loadedApplicationId : null}
          onApplicationCreated={openApplication}
          onOpenApplication={openApplication}
          onOpenApplications={openApplicationsScreen}
          onApplicationRenamed={onApplicationRenamed}
          onManageProfile={openProfileScreen}
          onManageEvidence={openEvidenceScreen}
          settings={
            <SettingsPage
              groups={[
                {
                  id: "display",
                  title: t`Display and language`,
                  content: (
                    <>
                      <DisplaySetting />
                      <ThemeSetting />
                      <ScreenLanguageSetting />
                    </>
                  ),
                },
                {
                  id: "writing",
                  title: t`Writing`,
                  content: (
                    <>
                      {showEverything ? (
                        <WorkspaceModelSummary
                          title={t`Configured model pair`}
                          {...defaultPairSides}
                          appliedProfiles={selectedModelProfiles?.refs ?? null}
                          profileWarning={modelProfileWarningText}
                        />
                      ) : null}
                      <SettingsRow
                        title={t`Writer and reviewer`}
                        detail={t`${modelDisplayName(defaultPairSides.author.model)} writes, ${modelDisplayName(defaultPairSides.critic.model)} reviews`}
                        notice={showEverything ? null : modelProfileWarningText}
                      >
                        {modelSettingsButtonNamed(t`Change models`)}
                      </SettingsRow>
                      {writingPolicyNode === undefined ? null : (
                        <SettingsRow
                          title={t`Writing policy`}
                          detail={t`The rules your CVs follow.`}
                        >
                          {writingPolicyNode}
                        </SettingsRow>
                      )}
                      {activePort.compactHistory === undefined ? null : (
                        <AdvancedOptions>
                          <AdvancedOption
                            title={t`Compact run history`}
                            effect={t`Rewrites this workspace's saved run history so it takes less space. It asks first and keeps a backup.`}
                          >
                            <CompactHistoryAction
                              key={state.workspaceId}
                              workspaceId={state.workspaceId}
                              compactHistory={activePort.compactHistory}
                              disabled={modelSettingsDisabled || reviewRunning}
                              disabledReason={modelSettingsDisabledReason}
                            />
                          </AdvancedOption>
                        </AdvancedOptions>
                      )}
                    </>
                  ),
                },
                ...(hostSettings.workspaceSettings === undefined
                  ? []
                  : [
                      {
                        id: "agents",
                        title: t`Agents and notifications`,
                        content: <HostWorkspaceSettings openEvidence={openEvidenceScreen} />,
                      },
                    ]),
                ...(hostSettings.accountSettings === undefined
                  ? []
                  : [
                      {
                        id: "account",
                        title: t`Account`,
                        content: hostSettings.accountSettings(),
                      },
                    ]),
              ]}
            />
          }
        />
      ),
    });
  }
  if (navigation.visited.includes("evidence")) {
    pages.push({
      key: "evidence",
      active: view.kind === "evidence",
      node: (
        <CareerEvidencePage
          errorMessage={importError}
          onOpenStep={flowStepHandlers}
          onOpenHome={goHome}
          onOpenSettings={openSettingsScreen}
          revision={knowledgeRevision}
          onEvidenceChanged={() =>
            void onKnowledgeSelectionSaved(state.workspaceId, workspaceGeneration).catch(
              () => undefined,
            )
          }
          lockedReason={
            profileGenerationForActiveWorkspace === null
              ? null
              : careerEvidenceLockedDuringGeneration()
          }
          card={
            <CareerEvidenceCard
              setup={state.setup}
              knowledge={{
                workspaceId: state.workspaceId,
                capabilities: activePort,
                revision: knowledgeRevision,
                disabled:
                  busy ||
                  knowledgePending ||
                  profilePendingForActiveWorkspace ||
                  pendingReviewAction !== null ||
                  state.execution.status === "running",
                onChanged: (workspaceId) =>
                  onKnowledgeSelectionSaved(workspaceId, workspaceGeneration),
                onRequestStoreForm: () => setStoreFormRequest((current) => current + 1),
                onPendingChange: (workspaceId, pending) =>
                  onKnowledgePendingChange(workspaceId, workspaceGeneration, pending),
              }}
              onAddLegacyUrl={addUrl === undefined ? undefined : (url) => addUrl("evidence", url)}
              knowledgeBase={knowledgePanelFor(true)}
              onOpenProfile={flowStepHandlers.profile}
            />
          }
        />
      ),
    });
  }
  if (navigation.visited.includes("profile")) {
    pages.push({
      key: "profile",
      active: view.kind === "profile",
      node: (
        <CareerProfilePage
          errorMessage={importError}
          onOpenStep={flowStepHandlers}
          onOpenHome={goHome}
          workflow={profilePanel}
        />
      ),
    });
  }
  // The application last opened stays while it is the one the window holds; opening another
  // application replaces it.
  const keptApplication = view.kind === "application" ? view : navigation.lastApplication;
  if (keptApplication !== null && loadedApplicationId === keptApplication.applicationId) {
    pages.push({
      key: pageKey(keptApplication),
      active: view.kind === "application",
      node: reviewWorkspace(keptApplication),
    });
  } else if (view.kind === "application") {
    pages.push({
      key: "opening",
      active: true,
      node: (
        <main className="boot-shell">
          <section className="panel boot-panel boot-panel-quiet">
            <p className="boot-loading" role="status" aria-live="polite">
              {t`Opening`} {view.name}…
            </p>
          </section>
        </main>
      ),
    });
  }

  // What runs while the person moves between pages, pinned to the window with a way back to it.
  // A running review belongs to the application the window holds, the one last opened.
  const runningApplication =
    reviewRunning && navigation.lastApplication?.applicationId === loadedApplicationId
      ? navigation.lastApplication
      : null;
  const activity: WorkspaceActivity | null =
    profileGenerationForActiveWorkspace !== null
      ? { kind: "profile-generation", generation: profileGenerationForActiveWorkspace }
      : runningApplication !== null
        ? { kind: "review-run", applicationName: runningApplication.name }
        : null;
  // The bar's action opens the page showing the operation, unless that page is already shown.
  let openActivity: (() => void) | undefined;
  if (profileGenerationForActiveWorkspace !== null) {
    if (view.kind !== "profile") openActivity = openProfileScreen;
  } else if (runningApplication !== null && pageKey(view) !== pageKey(runningApplication)) {
    openActivity = () =>
      showApplication(runningApplication.applicationId, (current) =>
        navigateTo(current, runningApplication),
      );
  }

  // On the simple path the open application already leads with these steps.
  const activityOnPage =
    !showEverything && activity?.kind === "review-run" && openActivity === undefined;

  return (
    <>
      {activity === null || modelEditorScreen !== null || activityOnPage ? null : (
        <WorkspaceActivityBar
          activity={activity}
          {...(openActivity === undefined ? {} : { onOpen: openActivity })}
        />
      )}
      <ActivityNotices
        notices={activityNotices}
        onOpen={openActivityNotice}
        onDismiss={dismissActivityNotice}
      />
      <div className="app-with-menu">
        {modelEditorScreen !== null ? null : (
          <AppMenu
            view={view}
            onOpen={{
              home: goHome,
              evidence: openEvidenceScreen,
              ...(profileCapabilities === null ? {} : { profile: openProfileScreen }),
              applications: openApplicationsScreen,
              settings: openSettingsScreen,
            }}
            hostActions={hostActions}
          />
        )}
        <div className="app-pages">
          {modelEditorScreen}
          {[...pages]
            .sort((left, right) => Number(right.active) - Number(left.active))
            .map((page) => (
              <KeptPage
                key={`${state.workspaceId}:${workspaceGeneration}:${page.key}`}
                active={page.active && modelEditorScreen === null}
              >
                {page.node}
              </KeptPage>
            ))}
        </div>
      </div>
    </>
  );
}
