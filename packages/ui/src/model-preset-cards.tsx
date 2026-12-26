import type { ModelProfilePreset } from "@draft-loop/application/model-profile-catalog";
import { t } from "@lingui/core/macro";
import type { ReactNode } from "react";
import type { ModelProfileSupportResult } from "./bridge.js";
import {
  modelProfileEntryForReference,
  modelProfileRouteIsSupported,
  offeredModelProfilePresets,
} from "./model-profile-picker-state.js";
import {
  formatUsdPerMillion,
  isDevelopmentPreset,
  modelDisplayName,
  presetDisplayName,
  providerDisplayName,
} from "./model-profile-presentation.js";

export const customPresetValue = "custom";

interface PresetPricing {
  readonly inputUsdPerMillion: number;
  readonly outputUsdPerMillion: number;
}

function presetRate(pricing: PresetPricing, separator: string): string {
  return `${formatUsdPerMillion(pricing.inputUsdPerMillion)}${separator}${formatUsdPerMillion(pricing.outputUsdPerMillion)}`;
}

/** A preset's public API rates: one short line for the card, the full wording for assistive tech. */
export function presetPriceText(
  writer: PresetPricing,
  reviewer: PresetPricing,
): { readonly short: string; readonly full: string } {
  return {
    short: `${presetRate(writer, "/")} · ${presetRate(reviewer, "/")} per M tokens`,
    full: t`Writer ${presetRate(writer, " / ")} · Reviewer ${presetRate(reviewer, " / ")} per million tokens (input / output)`,
  };
}
export const unsupportedSignInBadge = () => t`Not available with your current sign-in`;

interface ModelPresetCardsProps {
  readonly groupName: string;
  readonly checkedValue: string;
  /** Chosen reasoning levels, such as "writer high", shown on the checked preset's card. */
  readonly checkedNote?: string;
  readonly disabled: boolean;
  readonly support: ModelProfileSupportResult | undefined;
  readonly onSelect: (value: string) => void;
  readonly legend?: string;
  /** A card shown before the presets, in the same radio group. */
  readonly leading?: ReactNode;
  /** Whether the last card lets the person pick the writer and reviewer themselves. */
  readonly includeCustom?: boolean;
  /**
   * Leaves out the presets the host's sign-in cannot run. A host whose sign-in the person cannot
   * change (the hosted service) offers only what it runs (#1834).
   */
  readonly hideUnsupported?: boolean;
}

function presetSupported(
  preset: ModelProfilePreset,
  support: ModelProfileSupportResult | undefined,
): boolean {
  return (
    support === undefined ||
    (modelProfileRouteIsSupported(preset.author, support) &&
      modelProfileRouteIsSupported(preset.critic, support))
  );
}

function PresetCard({
  preset,
  groupName,
  checked,
  note,
  disabled,
  support,
  onSelect,
}: {
  readonly preset: ModelProfilePreset;
  readonly groupName: string;
  readonly checked: boolean;
  readonly note: string;
  readonly disabled: boolean;
  readonly support: ModelProfileSupportResult | undefined;
  readonly onSelect: (value: string) => void;
}) {
  const author = modelProfileEntryForReference(preset.author, "author");
  const critic = modelProfileEntryForReference(preset.critic, "critic");
  if (author === undefined || critic === undefined) return null;
  const unsupported = !presetSupported(preset, support);
  const authorName = modelDisplayName(author.profile.modelId);
  const criticName = modelDisplayName(critic.profile.modelId);
  const unvalidated =
    author.qualityStatus === "unvalidated" || critic.qualityStatus === "unvalidated";
  const price = presetPriceText(author.apiPricing, critic.apiPricing);
  return (
    <label className="model-preset-card">
      <input
        type="radio"
        name={groupName}
        value={preset.id}
        checked={checked}
        disabled={disabled}
        onChange={() => onSelect(preset.id)}
      />
      <span className="model-preset-card-title">
        {presetDisplayName(preset.label)}
        {note === "" ? null : <span className="model-preset-card-note"> · {note}</span>}
      </span>
      <span className="model-preset-card-line">
        <span aria-hidden="true">
          {authorName} → {criticName}
        </span>
        <span className="sr-only">
          {authorName} {t`writes ·`} {criticName} {t`reviews`}
        </span>
      </span>
      <span className="model-preset-card-meta">
        <span>
          {providerDisplayName(author.profile.provider)} +{" "}
          {providerDisplayName(critic.profile.provider)}
        </span>
        {unvalidated ? <span className="model-preset-badge">{t`Unvalidated`}</span> : null}
        {isDevelopmentPreset(preset) ? (
          <span className="model-preset-badge model-preset-badge-development">{t`Development`}</span>
        ) : null}
        {unsupported ? (
          <span className="model-preset-badge model-preset-badge-unsupported">
            {unsupportedSignInBadge()}
          </span>
        ) : null}
      </span>
      <span className="model-preset-card-meta model-preset-card-price" title={price.full}>
        <span aria-hidden="true">{price.short}</span>
        <span className="sr-only">{price.full}</span>
      </span>
    </label>
  );
}

export function ModelPresetCards({
  groupName,
  checkedValue,
  checkedNote = "",
  disabled,
  support,
  onSelect,
  legend = t`Choose a model pair`,
  leading = null,
  includeCustom = true,
  hideUnsupported = false,
}: ModelPresetCardsProps) {
  const offered = offeredModelProfilePresets(support);
  const presets = hideUnsupported
    ? offered.filter((preset) => presetSupported(preset, support))
    : offered;
  return (
    <fieldset className="model-preset-cards">
      <legend>{legend}</legend>
      <div className="model-preset-card-grid">
        {leading}
        {presets.map((preset) => (
          <PresetCard
            key={preset.id}
            preset={preset}
            groupName={groupName}
            checked={checkedValue === preset.id}
            note={checkedValue === preset.id ? checkedNote : ""}
            disabled={disabled}
            support={support}
            onSelect={onSelect}
          />
        ))}
        {includeCustom ? (
          <label className="model-preset-card model-preset-card-custom">
            <input
              type="radio"
              name={groupName}
              value={customPresetValue}
              checked={checkedValue === customPresetValue}
              disabled={disabled}
              onChange={() => onSelect(customPresetValue)}
            />
            <span className="model-preset-card-title">{t`Custom pair`}</span>
            <span className="model-preset-card-line">{t`Pick the writer and reviewer yourself.`}</span>
          </label>
        ) : null}
      </div>
    </fieldset>
  );
}
