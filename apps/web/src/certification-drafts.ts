import type { CertificationDraft } from "./certification-review-model.js";

/**
 * The certificates found but not added yet, kept in this browser so that reloading or leaving the
 * page loses neither the list nor the person's corrections (#4394). They hold what the review shows,
 * never the files. Signing out, adding or cancelling clears them.
 */
const prefix = "draft-loop.certification-drafts.";
const keptForMs = 30 * 24 * 60 * 60 * 1000;

const lasting = (): Storage | undefined => globalThis.localStorage;

const isDraft = (value: unknown): value is CertificationDraft => {
  if (typeof value !== "object" || value === null) return false;
  const draft = value as Record<string, unknown>;
  return (
    typeof draft.chosen === "boolean" &&
    (draft.kind === "certification" || draft.kind === "course") &&
    ["key", "name", "issuer", "issuedOn", "expiresOn", "url"].every(
      (field) => typeof draft[field] === "string",
    )
  );
};

/** The list kept for one job search of one account; empty when it is too old or unreadable. */
export function keptDrafts(
  owner: string,
  now = Date.now(),
  storage: () => Storage | undefined = lasting,
): readonly CertificationDraft[] {
  try {
    const kept = JSON.parse(storage()?.getItem(prefix + owner) ?? "null");
    if (!Array.isArray(kept?.drafts) || !(now - kept.savedAt < keptForMs)) return [];
    return kept.drafts.filter(isDraft);
  } catch {
    return [];
  }
}

/** Keeps the list as it stands, or forgets it once it is empty. */
export function keepDrafts(
  owner: string,
  drafts: readonly CertificationDraft[],
  now = Date.now(),
  storage: () => Storage | undefined = lasting,
): void {
  try {
    if (drafts.length === 0) storage()?.removeItem(prefix + owner);
    else storage()?.setItem(prefix + owner, JSON.stringify({ savedAt: now, drafts }));
  } catch {
    // Storage refused or full: the list then lasts as long as the page.
  }
}

/** Forgets every kept list, when the person signs out. */
export function forgetDrafts(storage: () => Storage | undefined = lasting): void {
  try {
    const store = storage();
    if (store === undefined) return;
    const names = Array.from({ length: store.length }, (_, index) => store.key(index));
    for (const name of names) if (name?.startsWith(prefix)) store.removeItem(name);
  } catch {
    // Storage refused: nothing was kept.
  }
}
