/**
 * Features a deployment shows to some organisations before everyone. A feature's own setting still
 * turns it on for all; a preview only adds the organisations listed here, so nothing listed means
 * nobody sees it early. The API and the worker read the same two settings.
 */
export const previewFeatures = ["certifications", "repository-facts"] as const;

export type PreviewFeature = (typeof previewFeatures)[number];

/** Whom a feature reaches: everyone, only the listed organisations, or nobody. */
export type FeatureReach =
  | { readonly kind: "everyone" }
  | { readonly kind: "preview"; readonly organisations: readonly string[] }
  | { readonly kind: "off" };

export class FeaturePreviewsConfigError extends Error {
  override readonly name = "FeaturePreviewsConfigError";
}

const organisationPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;

const entries = (value: string | undefined): readonly string[] =>
  (value ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");

/**
 * Reads whom `feature` reaches, given whether its own setting is on.
 *
 * - `DRAFT_LOOP_PREVIEW_FEATURES`: the features in preview, comma-separated. A name this release
 *   does not know is ignored and stays off, so the release before a new feature still starts.
 * - `DRAFT_LOOP_PREVIEW_ORGANISATIONS`: the organisation ids that see them, comma-separated.
 */
export function readFeatureReach(
  env: NodeJS.ProcessEnv,
  feature: PreviewFeature,
  on: boolean,
): FeatureReach {
  const organisations = entries(env.DRAFT_LOOP_PREVIEW_ORGANISATIONS);
  if (!organisations.every((id) => organisationPattern.test(id))) {
    throw new FeaturePreviewsConfigError(
      "DRAFT_LOOP_PREVIEW_ORGANISATIONS must be organisation ids, comma-separated.",
    );
  }
  if (on) return { kind: "everyone" };
  return organisations.length > 0 && entries(env.DRAFT_LOOP_PREVIEW_FEATURES).includes(feature)
    ? { kind: "preview", organisations }
    : { kind: "off" };
}

/** How one organisation sees the feature: as everyone does, early, or not at all. */
export function featureFor(
  reach: FeatureReach | undefined,
  organisationId: string,
): "on" | "preview" | "off" {
  if (reach === undefined || reach.kind === "off") return "off";
  if (reach.kind === "everyone") return "on";
  return reach.organisations.includes(organisationId) ? "preview" : "off";
}
