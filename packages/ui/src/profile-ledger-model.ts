import { t } from "@lingui/core/macro";
/**
 * What the Accomplishments section of the career profile shows (#3526): the ledger's entries
 * grouped by role, each role named from its profile facts, and one line on where the build
 * stands. Pure functions, so the wording is tested without rendering.
 */

import type {
  LedgerEntryView,
  LedgerPart,
  LedgerScreenView,
  LedgerStrength,
} from "./accomplishment-ledger-contract.js";
import type { CanonicalCandidateProfileFactResult } from "./bridge.js";

export interface LedgerRoleGroup {
  readonly subjectId: string;
  readonly title: string;
  readonly entries: readonly LedgerEntryView[];
}

export const ledgerPartLabels = (): Readonly<Record<LedgerPart, string>> => ({
  owned: t`Owned it`,
  led: t`Led it`,
  contributed: t`Contributed`,
});

export const ledgerStrengthLabels = (): Readonly<Record<LedgerStrength, string>> => ({
  "measured-outcome": t`Measured outcome`,
  "stated-outcome": t`Stated outcome`,
  "activity-only": t`No stated outcome`,
});

/** The role's name from its facts, in the ledger's order; the subject id when none is found. */
export function ledgerRoleTitle(
  entry: LedgerEntryView,
  facts: readonly CanonicalCandidateProfileFactResult[],
): string {
  const byId = new Map(facts.map((fact) => [fact.id, fact.value]));
  const values = entry.roleFactIds
    .map((id) => byId.get(id))
    .filter((value): value is string => value !== undefined && value.trim() !== "");
  return values.length === 0 ? t`Role ${entry.subjectId}` : [...new Set(values)].join(" · ");
}

/** Entries grouped by role, roles in the order their first entry appears. */
export function ledgerRoleGroups(
  entries: readonly LedgerEntryView[],
  facts: readonly CanonicalCandidateProfileFactResult[],
): readonly LedgerRoleGroup[] {
  const groups = new Map<string, { title: string; entries: LedgerEntryView[] }>();
  for (const entry of entries) {
    const group = groups.get(entry.subjectId);
    if (group === undefined) {
      groups.set(entry.subjectId, { title: ledgerRoleTitle(entry, facts), entries: [entry] });
    } else {
      group.entries.push(entry);
    }
  }
  return [...groups].map(([subjectId, group]) => ({ subjectId, ...group }));
}

/** Where the build of the newest reviewed version stands, as one line; undefined when settled. */
export function ledgerBuildMessage(view: LedgerScreenView): string | undefined {
  const build = view.build;
  if (build === undefined) return undefined;
  switch (build.status) {
    case "pending":
      return t`Listing your accomplishments. This can take several minutes on a large profile; you can leave this page and come back.`;
    case "failed":
      return t`The list could not be built. Try again.`;
    case "done":
      switch (build.outcome) {
        case "built":
        case "kept":
          return undefined;
        case "superseded":
          return t`Your profile was reviewed again while the list was being built. List them again.`;
        case "paused":
          return t`Model calls are paused for maintenance. Try again later.`;
        case "over-limit":
          return t`This list costs more than one build may spend, so it was stopped. Nothing was saved.`;
        case "consent-required":
          return t`Allow sending your evidence to the model provider first.`;
        case "not-reviewed":
          return t`Review this profile first.`;
        default:
          return t`The list could not be built. Try again.`;
      }
  }
}

/** True while a build waits or runs, so the screen reads again shortly. */
export function ledgerBuildPending(view: LedgerScreenView | null | undefined): boolean {
  return view?.build?.status === "pending";
}
