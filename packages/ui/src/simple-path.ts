import type { DisplayMode } from "./display-preference.js";

/**
 * The simple path (#3596): on Guided and the simple view, Redakloop takes every decision that is
 * technical, has a safe default or can be undone later, and says what it chose. Show everything
 * takes none of them, so a detailed user keeps every manual step.
 *
 * - `redakloop`: taken for the person on the simple path, shown as a "Chosen for you" line.
 * - `user`: always the person's: their own input, sending data out the first time, spending,
 *   and what their CV claims.
 * - `shared`: Redakloop takes it only when it costs nothing more, and asks otherwise.
 */
export type DecisionOwner = "redakloop" | "user" | "shared";

export type SimplePathDecisionKey =
  | "display-mode"
  | "knowledge-base"
  | "add-documents"
  | "fetch-page"
  | "send-documents"
  | "profile-build"
  | "profile-name"
  | "profile-version"
  | "profile-points"
  | "confirm-facts"
  | "accomplishments"
  | "application-name"
  | "application-folder"
  | "cv-language"
  | "requirements-extract"
  | "requirements-accept"
  | "model-pair"
  | "autopilot"
  | "page-length"
  | "spend-credit"
  | "unsupported-claims"
  | "disputed-claims"
  | "restart-stopped-run"
  | "run-draft"
  | "approve"
  | "export-format";

export interface SimplePathDecision {
  readonly key: SimplePathDecisionKey;
  readonly owner: DecisionOwner;
}

/** Who owns each decision on the simple path, in the order a first journey meets them. */
export const simplePathDecisions: readonly SimplePathDecision[] = [
  { key: "display-mode", owner: "user" },
  { key: "knowledge-base", owner: "redakloop" },
  { key: "add-documents", owner: "user" },
  { key: "fetch-page", owner: "user" },
  { key: "send-documents", owner: "user" },
  { key: "profile-build", owner: "redakloop" },
  { key: "profile-name", owner: "redakloop" },
  { key: "profile-version", owner: "redakloop" },
  { key: "profile-points", owner: "redakloop" },
  { key: "confirm-facts", owner: "user" },
  { key: "accomplishments", owner: "redakloop" },
  { key: "application-name", owner: "redakloop" },
  { key: "application-folder", owner: "redakloop" },
  { key: "cv-language", owner: "redakloop" },
  { key: "requirements-extract", owner: "redakloop" },
  { key: "requirements-accept", owner: "redakloop" },
  { key: "model-pair", owner: "redakloop" },
  { key: "autopilot", owner: "redakloop" },
  { key: "page-length", owner: "redakloop" },
  { key: "spend-credit", owner: "user" },
  { key: "unsupported-claims", owner: "redakloop" },
  { key: "disputed-claims", owner: "user" },
  { key: "restart-stopped-run", owner: "shared" },
  { key: "run-draft", owner: "redakloop" },
  { key: "approve", owner: "user" },
  { key: "export-format", owner: "redakloop" },
];

/** True when the screens take the simple path: Guided, the simple view, or no answer yet. */
export function takesSimplePath(mode: DisplayMode | null): boolean {
  return mode !== "everything";
}

/**
 * True when Redakloop takes this decision for a person in this display mode. Show everything
 * takes none; a decision the person owns is never taken for them.
 */
export function redakloopDecides(mode: DisplayMode | null, key: SimplePathDecisionKey): boolean {
  if (!takesSimplePath(mode)) return false;
  const decision = simplePathDecisions.find((entry) => entry.key === key);
  return decision?.owner === "redakloop";
}

/** The page length Redakloop picks: one page up to about ten years of roles, two above. */
export function simplePathPageLength(yearsOfRoles: number): "one-page" | "two-page" {
  return yearsOfRoles <= 10 ? "one-page" : "two-page";
}

/** The export Redakloop picks: the Modern template as a PDF. */
export const simplePathExport = { template: "modern", format: "pdf" } as const;
