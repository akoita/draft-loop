import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import type { CvSelection } from "@draft-loop/schemas/cv-selection";

import { ledgerEntryText } from "./ledger-requirement-match.js";

/*
 * The run's CV selection as the writer reads it (#3570): the kept ledger entries, grouped by role
 * in the role frame's order, each with its id, tier and words from the ledger version. Cut entries
 * stay out. The writer still cites retrievedEvidence for every claim: the selection says what to
 * include, never what is true.
 */

export interface AuthorCvSelectionEntry {
  readonly id: string;
  readonly tier: "must-include" | "should-include";
  readonly text: string;
}

export interface AuthorCvSelectionRole {
  readonly role: string;
  readonly entries: readonly AuthorCvSelectionEntry[];
}

export interface AuthorCvSelection {
  readonly roles: readonly AuthorCvSelectionRole[];
}

/** A must-include entry as the presence check reads it (#3572). */
export type MustIncludeEntry = Pick<AccomplishmentLedgerEntry, "id" | "action">;

/** A ledger entry as the critic's omission check reads it (#3583): its role and its words. */
export interface LedgerOmissionEntry extends MustIncludeEntry {
  readonly role: string;
  readonly text: string;
  /** True when the selection cut the entry for this job: leaving it out was a choice (#3834). */
  readonly cut?: true;
}

/** The given ledger entries with the selection's label of their role, or "" when unframed. */
export function ledgerOmissionEntries(
  selection: Pick<CvSelection, "roles"> & Partial<Pick<CvSelection, "items">>,
  entries: readonly AccomplishmentLedgerEntry[],
): readonly LedgerOmissionEntry[] {
  const labels = new Map(selection.roles.map((role) => [role.subjectId, roleLabel(role)]));
  const cut = new Set(
    (selection.items ?? []).filter(({ tier }) => tier === "cut").map(({ entryId }) => entryId),
  );
  return entries.map((entry) => ({
    id: entry.id,
    action: entry.action,
    role: labels.get(entry.subjectId) ?? "",
    text: ledgerEntryText(entry),
    ...(cut.has(entry.id) ? { cut: true as const } : {}),
  }));
}

/** The selection's entries of the given tiers that the ledger version holds. */
function entriesOfTiers(
  selection: Pick<CvSelection, "items">,
  entries: readonly AccomplishmentLedgerEntry[],
  tiers: ReadonlySet<string>,
): readonly MustIncludeEntry[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return selection.items.flatMap((item) => {
    const entry = tiers.has(item.tier) ? byId.get(item.entryId) : undefined;
    return entry === undefined ? [] : [{ id: entry.id, action: entry.action }];
  });
}

/** The selection's must-include entries that the ledger version holds. */
export function mustIncludeEntries(
  selection: Pick<CvSelection, "items">,
  entries: readonly AccomplishmentLedgerEntry[],
): readonly MustIncludeEntry[] {
  return entriesOfTiers(selection, entries, new Set(["must-include"]));
}

/** Every kept entry (must-include and should-include), for the thin-draft comparison (#3573). */
export function keptEntries(
  selection: Pick<CvSelection, "items">,
  entries: readonly AccomplishmentLedgerEntry[],
): readonly MustIncludeEntry[] {
  return entriesOfTiers(selection, entries, new Set(["must-include", "should-include"]));
}

/** Added to the author prompt from `cli-author-v23`; it never overrides the grounding rules. */
export const cvSelectionAuthorInstructions =
  " When cvSelection is present, it lists the candidate's accomplishments chosen for this job, grouped by role in the order the Experience section lists them. Include every must-include entry in its role, and include should-include entries as room allows, most relevant first. Write each from the retrievedEvidence that states it and cite that evidence as usual; when no retrievedEvidence states an entry, leave it out. Keep a role that has selected entries, at least as a role line. cvSelection is a choice of what to include, not evidence: never add a fact, number, date, employer or technology because an entry mentions it, and never mention the selection in the CV text. A candidate direction, when present, takes precedence over it.";

const roleLabel = (role: CvSelection["roles"][number]) =>
  [role.role, role.employer].filter((part) => part !== undefined && part !== "").join(", ");

/** The writer's view of a selection; undefined when it keeps nothing. */
export function authorCvSelection(
  selection: Pick<CvSelection, "roles" | "items">,
  entries: readonly AccomplishmentLedgerEntry[],
): AuthorCvSelection | undefined {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const kept = selection.items.filter(
    (item): item is typeof item & { readonly tier: AuthorCvSelectionEntry["tier"] } =>
      item.tier !== "cut" && byId.has(item.entryId),
  );
  // Several documents can state one job (#4064): its entries are listed under it once.
  const jobKey = (role: CvSelection["roles"][number]) =>
    `${roleLabel(role)}|${role.dates ?? role.subjectId}`;
  const subjectsOf = Map.groupBy(selection.roles, jobKey);
  const roles = [...subjectsOf.values()]
    .map((stated) => ({
      role: roleLabel(stated[0] as CvSelection["roles"][number]),
      entries: kept
        .filter((item) => stated.some(({ subjectId }) => subjectId === item.subjectId))
        .sort((left, right) =>
          left.tier === right.tier ? 0 : left.tier === "must-include" ? -1 : 1,
        )
        .map((item) => ({
          id: item.entryId,
          tier: item.tier,
          text: ledgerEntryText(byId.get(item.entryId) as AccomplishmentLedgerEntry),
        })),
    }))
    .filter((role) => role.entries.length > 0);
  const framed = new Set(selection.roles.map(({ subjectId }) => subjectId));
  const unframed = kept.filter((item) => !framed.has(item.subjectId));
  if (unframed.length > 0) {
    roles.push({
      role: "",
      entries: unframed.map((item) => ({
        id: item.entryId,
        tier: item.tier,
        text: ledgerEntryText(byId.get(item.entryId) as AccomplishmentLedgerEntry),
      })),
    });
  }
  return roles.length === 0 ? undefined : { roles };
}
