import {
  initialSetupPresetId,
  presetsWithinTiers,
  type WorkspaceSetupPreset,
  workspaceSetupPresets,
} from "@draft-loop/ui/workspace-setup";

import { routablePresets } from "./workspace-model.js";

interface CatalogModel {
  readonly company: string;
  readonly model: string;
  readonly tier: string;
}

interface ModelSide {
  readonly company: string;
  readonly model: string;
}

/** A catalog entry with the reference an application's own pair names it by. */
interface CatalogProfile extends CatalogModel {
  readonly id: string;
  readonly version: number;
}

interface ProfileRef {
  readonly id: string;
  readonly version: number;
}

export interface ModelPair {
  readonly author: ModelSide;
  readonly critic: ModelSide;
}

/**
 * The two models a run of an application uses: its own pair when it has one, otherwise the
 * account's default. A side the catalog no longer lists reads as the default; the run's own gate
 * stays the final word.
 */
export function applicationRunPair(
  defaults: ModelPair,
  own: { readonly author: ProfileRef; readonly critic: ProfileRef } | null | undefined,
  catalog: readonly CatalogProfile[],
): ModelPair {
  if (own === null || own === undefined) return defaults;
  const side = (ref: ProfileRef, fallback: ModelSide): ModelSide =>
    catalog.find(({ id, version }) => id === ref.id && version === ref.version) ?? fallback;
  return {
    author: side(own.author, defaults.author),
    critic: side(own.critic, defaults.critic),
  };
}

/** What the start dialog offers when the workspace's pair is outside the plan (#2864). */
export interface PlanPresetChoice {
  /** The presets whose two models the service routes and the plan's tiers allow, best first. */
  readonly presets: readonly WorkspaceSetupPreset[];
  /** The preset the dialog selects first. */
  readonly initialId: string;
}

/** The tiers the catalog lists a model under; one model can have profiles in several. */
function tiersOf(side: ModelSide, catalog: readonly CatalogModel[]): readonly string[] {
  return catalog
    .filter(({ company, model }) => company === side.company && model === side.model)
    .map(({ tier }) => tier);
}

/**
 * The choice to offer, or undefined when the pair is within the plan or the plan's tiers are
 * unknown (owner-token mode, or a plan that names none). A model the catalog does not list counts
 * as outside the plan; a model listed under several tiers counts as inside when one is allowed,
 * and the run's own gate stays the final word.
 */
export function planPresetChoice(
  pair: ModelPair,
  catalog: readonly CatalogModel[],
  planTiers: readonly string[] | undefined,
): PlanPresetChoice | undefined {
  if (planTiers === undefined) return undefined;
  const allowed = (side: ModelSide) =>
    tiersOf(side, catalog).some((tier) => planTiers.includes(tier));
  if (allowed(pair.author) && allowed(pair.critic)) return undefined;
  const presets = presetsWithinTiers(routablePresets(workspaceSetupPresets(), catalog), planTiers);
  if (presets.length === 0) return undefined;
  return { presets, initialId: initialSetupPresetId(presets) };
}

/** What the catalog says about testing-only models (#4117). */
export interface TestingModelCatalog {
  readonly models: readonly (CatalogModel & { readonly testingOnly: boolean })[];
  readonly presets: readonly { readonly id: string }[];
}

/**
 * The presets to switch to when the run would use a testing-only model, or undefined when it does
 * not or the plan allows none. The choice is offered, never required: the pair stays the person's.
 */
export function testingPairReplacement(
  pair: ModelPair,
  catalog: TestingModelCatalog,
  planTiers: readonly string[] | undefined,
): PlanPresetChoice | undefined {
  const testing = (side: ModelSide) =>
    catalog.models.some(
      ({ company, model, testingOnly }) =>
        testingOnly && company === side.company && model === side.model,
    );
  if (!testing(pair.author) && !testing(pair.critic)) return undefined;
  const presets = presetsWithinTiers(
    routablePresets(workspaceSetupPresets(), catalog.models),
    planTiers,
  ).filter(({ id }) => catalog.presets.some((offered) => offered.id === id));
  if (presets.length === 0) return undefined;
  return { presets, initialId: initialSetupPresetId(presets) };
}
