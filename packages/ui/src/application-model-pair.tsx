import type { ModelProfileReferences } from "@draft-loop/application/model-profile-selection";
import { t } from "@lingui/core/macro";
import { useState } from "react";
import type { ApplicationModelProfilesView } from "./application-contract.js";
import type { ModelProfileSupportResult } from "./bridge.js";
import { useShowEverything } from "./display-preference.js";
import type { ProviderTransmissionIdentity, ReviewScreenState } from "./model.js";
import { ModelPresetCards } from "./model-preset-cards.js";
import {
  modelProfileEntryForReference,
  modelProfilePresetReferences,
  modelProfilePresets,
  modelProfileReferencesEqual,
  offeredModelProfilePresets,
  withModelProfileLevels,
  workspaceModelsForProfileReferences,
} from "./model-profile-picker-state.js";
import { modelDisplayName, presetDisplayName } from "./model-profile-presentation.js";
import { SetupOption } from "./setup-option.js";
import { TestingModelWarning } from "./testing-model-warning.js";

/** The choice that keeps the workspace's pair for the application. */
export const workspacePairValue = "workspace";

export interface ModelPairSides {
  readonly author: ProviderTransmissionIdentity;
  readonly critic: ProviderTransmissionIdentity;
}

/** The radio value for an application's pair: the workspace's, a preset's id, or none for a custom pair. */
export function applicationPairValue(pair: ApplicationModelProfilesView | null): string {
  if (pair === null) return workspacePairValue;
  const preset = modelProfilePresets.find((candidate) =>
    modelProfileReferencesEqual(modelProfilePresetReferences(candidate), pair),
  );
  return preset?.id ?? "";
}

/** The pair a radio value stands for: `null` for the workspace's, `undefined` when unknown. */
export function applicationPairForValue(
  value: string,
): ApplicationModelProfilesView | null | undefined {
  if (value === workspacePairValue) return null;
  const preset = modelProfilePresets.find((candidate) => candidate.id === value);
  return preset === undefined ? undefined : (modelProfilePresetReferences(preset) ?? undefined);
}

function sideFor(
  reference: ModelProfileReferences["author"],
  role: "author" | "critic",
  current: ProviderTransmissionIdentity,
): ProviderTransmissionIdentity | undefined {
  const entry = modelProfileEntryForReference(reference, role);
  if (entry === undefined) return undefined;
  return {
    company: entry.profile.provider,
    model: entry.profile.modelId,
    endpoint: entry.profile.provider === current.company ? current.endpoint : "",
  };
}

/**
 * The workspace's own pair. A loaded application with its own pair makes the host report that pair,
 * so the workspace's sides then come from the workspace's applied profiles.
 */
export function workspacePairSides(
  state: ReviewScreenState,
  applicationPair: ApplicationModelProfilesView | null,
  workspaceProfiles: ModelProfileReferences | null,
): ModelPairSides {
  const { author, critic } = state.providerTransmissionPreflight;
  if (applicationPair === null || workspaceProfiles === null) return { author, critic };
  const workspaceAuthor = sideFor(workspaceProfiles.author, "author", author);
  const workspaceCritic = sideFor(workspaceProfiles.critic, "critic", critic);
  return workspaceAuthor === undefined || workspaceCritic === undefined
    ? { author, critic }
    : { author: workspaceAuthor, critic: workspaceCritic };
}

/** The state as the workspace's settings see it, without an application's own pair. */
export function workspaceScopedState(
  state: ReviewScreenState,
  applicationPair: ApplicationModelProfilesView | null,
  workspaceProfiles: ModelProfileReferences | null,
): ReviewScreenState {
  if (applicationPair === null) return state;
  const sides = workspacePairSides(state, applicationPair, workspaceProfiles);
  return {
    ...state,
    providerTransmissionPreflight: { ...state.providerTransmissionPreflight, ...sides },
  };
}

export interface ApplicationModelPairChoiceProps {
  /** The application's own pair, or `null` while it uses the workspace's. */
  readonly pair: ApplicationModelProfilesView | null;
  readonly workspace: ModelPairSides;
  readonly support: ModelProfileSupportResult | undefined;
  readonly saving: boolean;
  readonly errorMessage: string | null;
  /** Holds the choice without the saving line, for example while a start is pending. */
  readonly disabled?: boolean;
  readonly onChoose: (pair: ApplicationModelProfilesView | null) => void;
}

/** Keeps the workspace's pair for one application, or picks a preset pair for it alone. */
export function ApplicationModelPairChoice({
  pair,
  workspace,
  support,
  saving,
  errorMessage,
  disabled = false,
  onChoose,
}: ApplicationModelPairChoiceProps) {
  const checked = applicationPairValue(pair);
  const locked = saving || disabled;
  const own = pair === null ? null : workspaceModelsForProfileReferences(pair);
  // A pair no card names, such as a preset the host no longer offers, is named in words.
  const unlisted =
    pair !== null && !offeredModelProfilePresets(support).some(({ id }) => id === checked);
  const showEverything = useShowEverything();
  const choice = (
    <>
      <p className="subtle">{t`Other applications keep your default pair. A run records the pair it used, so changing it later does not change past reviews.`}</p>
      <ModelPresetCards
        groupName="application-model-pair"
        legend={t`Model pair for this application`}
        checkedValue={checked}
        disabled={locked}
        support={support}
        includeCustom={false}
        leading={
          <label className="model-preset-card">
            <input
              type="radio"
              name="application-model-pair"
              value={workspacePairValue}
              checked={checked === workspacePairValue}
              disabled={locked}
              onChange={() => onChoose(null)}
            />
            <span className="model-preset-card-title">{t`Default pair`}</span>
            <span className="model-preset-card-line">
              {modelDisplayName(workspace.author.model)} {t`writes ·`}{" "}
              {modelDisplayName(workspace.critic.model)} {t`reviews`}
            </span>
            <span className="model-preset-card-meta">{t`The pair chosen in Settings. Default.`}</span>
          </label>
        }
        onSelect={(value) => {
          const chosen = applicationPairForValue(value);
          if (chosen !== undefined) onChoose(chosen);
        }}
      />
      {unlisted ? <p className="subtle">{t`Now: ${applicationPairLabel(pair)}`}</p> : null}
      <TestingModelWarning
        authorModel={own?.authorModel ?? workspace.author.model}
        criticModel={own?.criticModel ?? workspace.critic.model}
      />
      {saving ? <p className="flow-status" role="status">{t`Saving the model pair…`}</p> : null}
      {errorMessage === null ? null : (
        <p className="setup-blocker" role="alert">
          {errorMessage}
        </p>
      )}
    </>
  );
  if (!showEverything) {
    return (
      <SetupOption
        label={t`Writer and reviewer`}
        value={
          pair === null
            ? t`${modelDisplayName(workspace.author.model)} writes, ${modelDisplayName(workspace.critic.model)} reviews`
            : applicationPairLabel(pair)
        }
      >
        {choice}
      </SetupOption>
    );
  }
  return (
    <details className="flow-model-pair" open={pair !== null}>
      <summary>
        {pair === null
          ? t`Use a different model pair for this application`
          : t`This application uses its own model pair`}
      </summary>
      {choice}
    </details>
  );
}

/**
 * Saves the application's pair through the host's `setApplicationModels`; resolves with the
 * message to show when it fails, or null.
 */
export async function saveApplicationModelPair(
  pair: ApplicationModelProfilesView | null,
  save: (pair: ApplicationModelProfilesView | null) => Promise<unknown>,
): Promise<string | null> {
  try {
    await save(pair);
    return null;
  } catch (reason: unknown) {
    return reason instanceof Error && reason.message.trim() !== ""
      ? reason.message
      : t`The model pair could not be saved.`;
  }
}

export interface ApplicationModelPairControlProps {
  readonly pair: ApplicationModelProfilesView | null;
  readonly workspace: ModelPairSides;
  readonly support: ModelProfileSupportResult | undefined;
  readonly disabled: boolean;
  /** Sets or clears the pair, then reloads the review state so the preflight follows it. */
  readonly onSave: (pair: ApplicationModelProfilesView | null) => Promise<unknown>;
}

/** The pair choice with its own saving state and failure, for the application screen. */
export function ApplicationModelPairControl({
  pair,
  workspace,
  support,
  disabled,
  onSave,
}: ApplicationModelPairControlProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choose = async (next: ApplicationModelProfilesView | null) => {
    if (saving || disabled) return;
    setSaving(true);
    setError(null);
    setError(await saveApplicationModelPair(next, onSave));
    setSaving(false);
  };
  return (
    <ApplicationModelPairChoice
      pair={pair}
      workspace={workspace}
      support={support}
      saving={saving}
      errorMessage={error}
      disabled={disabled}
      onChoose={(next) => void choose(next)}
    />
  );
}

/** One line naming an application's own pair, for summaries. */
export function applicationPairLabel(pair: ApplicationModelProfilesView): string {
  const preset = modelProfilePresets.find(
    (candidate) => candidate.id === applicationPairValue(pair),
  );
  return withModelProfileLevels(
    preset === undefined
      ? t`Custom pair ${pair.author.id}@${pair.author.version} and ${pair.critic.id}@${pair.critic.version}`
      : `Preset ${presetDisplayName(preset.label)}`,
    pair,
  );
}
