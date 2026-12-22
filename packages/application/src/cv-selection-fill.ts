import type { ArtifactEvidenceReference, DraftArtifact } from "@draft-loop/schemas";
import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import type { CvSelection } from "@draft-loop/schemas/cv-selection";

import { extractMetricKeys } from "@draft-loop/validation";

import { withNamedFigureEvidence } from "./cv-selection-fill-figures.js";
import { bulletSeriesEndingAt, maximumBulletsPerSeries } from "./cv-selection-fill-limit.js";
import { knownRoles, projectPlace, rolePlace } from "./cv-selection-fill-place.js";
import { entriesInOtherLanguage, sayTheSame } from "./cv-selection-fill-stated.js";
import { inCvVoice } from "./cv-selection-fill-voice.js";
import { entriesCarriedByDraft } from "./cv-selection-presence.js";
import {
  type ProjectHeading,
  projectHeadingOf,
  unnamedProjectLines,
  withProjectLines,
} from "./cv-selection-project-host.js";
import { type LedgerEvidenceContext, ledgerEntryEvidence } from "./ledger-entry-evidence.js";
import type { NamedRole } from "./role-header-match.js";

/*
 * An accomplishment chosen for the job (must-include, then should-include, #3895) that the
 * writer left out is added by code (#3891). The selection chose
 * it for the job and the draft holds its role, so the only thing missing is the line: it is added
 * under that role in the accomplishment's own words, with the sources the entry rests on, before
 * the critic reads the draft. No model call. An entry with no source to cite, or whose role the
 * draft does not hold, is left to the presence finding. Off unless the setting is `on`, until a
 * measured review decides.
 */

export const cvSelectionFillSetting = "DRAFT_LOOP_CV_SELECTION_FILL";
export const selectionFillCode = "selection-entry-added";
export const selectionFillBlockPrefix = "selection-added-";

export function cvSelectionFillEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env[cvSelectionFillSetting]?.trim().toLowerCase() === "on";
}

/** What adding one chosen entry needs: its words, its role and what it cites. */
export interface SelectionFill extends Pick<AccomplishmentLedgerEntry, "id" | "action"> {
  readonly role?: string | undefined;
  readonly employer?: string | undefined;
  /** The profile subject it belongs to, and the project's cited name when no role holds it. */
  readonly subjectId?: string | undefined;
  readonly project?: ProjectHeading | undefined;
  /** Its tier in the selection; only a should-include line yields to the series limit. */
  readonly tier?: "must-include" | "should-include" | undefined;
  readonly evidence: readonly ArtifactEvidenceReference[];
}

/** The selection's chosen entries, must-include first (#3895), with their role and evidence. */
export function selectionFills(
  selection: Pick<CvSelection, "roles" | "items">,
  entries: readonly AccomplishmentLedgerEntry[],
  facts: readonly unknown[] = [],
): readonly SelectionFill[] {
  // A caller's facts may be a narrow view without sources: only sourced facts can be cited.
  const sourced = facts.filter(
    (fact): fact is NonNullable<LedgerEvidenceContext["facts"]>[number] =>
      typeof fact === "object" && fact !== null && "provenance" in fact && "id" in fact,
  );
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const roles = new Map(selection.roles.map((role) => [role.subjectId, role]));
  // Must-include entries first, so a later cut to the page target takes the others first.
  const chosen = [
    ...selection.items.filter((item) => item.tier === "must-include"),
    ...selection.items.filter((item) => item.tier === "should-include"),
  ];
  return chosen.flatMap((item) => {
    const entry = byId.get(item.entryId);
    if (entry === undefined) return [];
    const role = roles.get(item.subjectId);
    const project = role === undefined ? projectHeadingOf(item.subjectId, facts) : undefined;
    return [
      {
        id: entry.id,
        action: entry.action,
        role: role?.role,
        employer: role?.employer,
        subjectId: item.subjectId,
        tier: item.tier === "must-include" ? "must-include" : "should-include",
        ...(project === undefined ? {} : { project }),
        // A named figure past the end of the entry's quote is cited from where it is stated.
        evidence: withNamedFigureEvidence(
          entry.action,
          ledgerEntryEvidence(entry, { entries, facts: sourced }),
          sourced,
        ),
      },
    ];
  });
}

const blockId = (entryId: string) =>
  `${selectionFillBlockPrefix}${entryId.replace(/[^A-Za-z0-9-]+/gu, "-")}`;

/**
 * Why a missing entry was not added (#3915): nothing to cite, a figure unshown, no place, a
 * series of bullets already at its limit (#3983), or words in another language than the draft.
 */
export type SelectionFillSkipReason =
  | "no-source"
  | "figure-not-shown"
  | "no-place"
  | "series-full"
  | "other-language";

/** The sentence a presence finding adds for an entry the app could not add itself. */
export const selectionFillSkipSentences: Readonly<Record<SelectionFillSkipReason, string>> = {
  "no-source":
    "The app could not add it itself: no passage of your own material in the career profile states it.",
  "figure-not-shown":
    "The app could not add it itself: it holds a figure that the passages it cites do not show.",
  "no-place":
    "The app could not add it itself: the draft holds no role or project to put it under.",
  "series-full": "The app did not add it itself: its role already holds six bullets in a row.",
  "other-language":
    "The app could not add it itself: your career profile states it in another language than this draft.",
};

export interface SelectionFillResult {
  readonly artifact: DraftArtifact;
  /** The entries added, in the order given. */
  readonly added: readonly SelectionFill[];
  /** Why each missing entry that was not added was skipped, by entry id (#3915). */
  readonly skipped?: ReadonlyMap<string, SelectionFillSkipReason>;
  /**
   * Entries the draft states in words that cannot be matched to theirs (#4000): a translation, or
   * another wording of an added line. They are not missing.
   */
  readonly stated?: ReadonlySet<string>;
}

/** The draft with every missing chosen entry that can be placed and cited added to it. */
export function fillMissingSelectionEntries(
  artifact: DraftArtifact,
  fills: readonly SelectionFill[],
  /** The profile's roles, whose names and dates tell where each job starts and ends. */
  profileRoles: readonly NamedRole[] = [],
): SelectionFillResult {
  const carried = entriesCarriedByDraft(
    fills.map(({ id, action }) => ({ id, action })),
    artifact,
  );
  const existing = new Set(
    artifact.sections.flatMap((section) => section.blocks.map((block) => block.id)),
  );
  const after = new Map<string, SelectionFill[]>();
  const added: SelectionFill[] = [];
  // Project work with no line to go under gets a place of its own in Projects (#3946).
  const homeless: SelectionFill[] = [];
  const roles = knownRoles(fills, profileRoles);
  const language = entriesInOtherLanguage(fills, artifact);
  const stated = new Set(language.cited);
  const skipped = new Map<string, SelectionFillSkipReason>();
  // Bullets per series of the section the app writes: a named project, else the unnamed lines.
  const written = new Map([["", unnamedProjectLines(artifact)]]);
  for (const fill of fills) {
    if (carried.has(fill.id) || existing.has(blockId(fill.id))) continue;
    if (fill.action.value.trim() === "" || stated.has(fill.id)) continue;
    if (added.some((other) => sayTheSame(other, fill))) {
      stated.add(fill.id);
      continue;
    }
    if (language.foreign.has(fill.id)) {
      skipped.set(fill.id, "other-language");
      continue;
    }
    if (fill.evidence.length === 0) {
      skipped.set(fill.id, "no-source");
      continue;
    }
    // The final checks refuse a figure the cited excerpts do not show, and only the person can
    // settle that: such a line would stop the review, so its finding stays instead (#3912).
    const shown = new Set(
      extractMetricKeys(fill.evidence.map(({ excerpt }) => excerpt).join("\n")),
    );
    if (extractMetricKeys(fill.action.value).some((metric) => !shown.has(metric))) {
      skipped.set(fill.id, "figure-not-shown");
      continue;
    }
    const employed = fill.role !== undefined || fill.employer !== undefined;
    const last = employed
      ? rolePlace(artifact.sections, fill, roles)
      : projectPlace(artifact.sections, fill);
    if (last === undefined) {
      if (employed) {
        skipped.set(fill.id, "no-place");
        continue;
      }
      // A project with a heading line is its own series; lines with none share one (#3985).
      const series = fill.project === undefined ? "" : (fill.subjectId ?? "");
      const held = written.get(series) ?? 0;
      if (fill.tier === "should-include" && held >= maximumBulletsPerSeries) {
        skipped.set(fill.id, "series-full");
        continue;
      }
      written.set(series, held + 1);
      homeless.push(fill);
      added.push(fill);
      continue;
    }
    const queued = after.get(last.id) ?? [];
    if (
      fill.tier === "should-include" &&
      bulletSeriesEndingAt(artifact.sections, last) + queued.length >= maximumBulletsPerSeries
    ) {
      skipped.set(fill.id, "series-full");
      continue;
    }
    after.set(last.id, [...queued, fill]);
    added.push(fill);
  }
  if (added.length === 0) return { artifact, added, skipped, stated };
  const claims: DraftArtifact["claims"] = [];
  const sections = artifact.sections.map((section) => ({
    ...section,
    blocks: section.blocks.flatMap((block) => [
      block,
      ...(after.get(block.id) ?? []).map((fill) => {
        const id = blockId(fill.id);
        // The profile's words, in the CV's voice: "his manager" reads as a copied note (#3979).
        const text = inCvVoice(fill.action.value.trim(), artifact.language);
        claims.push({
          id: `claim-${id}`,
          text,
          sectionId: section.id,
          blockId: id,
          substantive: true,
          status: "unverified",
          evidence: [...fill.evidence],
        });
        return { id, type: "bullet" as const, text, claimIds: [`claim-${id}`] };
      }),
    ]),
  }));
  return {
    artifact: withProjectLines(
      { ...artifact, sections, claims: [...artifact.claims, ...claims] },
      homeless.map((fill) => ({
        blockId: blockId(fill.id),
        text: inCvVoice(fill.action.value.trim(), artifact.language),
        subjectId: fill.subjectId,
        project: fill.project,
        evidence: fill.evidence,
      })),
    ),
    added,
    skipped,
    stated,
  };
}

/** One warning that tells the person which lines the app added, so they can reword or cut them. */
export function selectionFillFindings(added: readonly SelectionFill[]) {
  if (added.length === 0) return [];
  const count = added.length;
  return [
    {
      code: selectionFillCode,
      category: "coverage" as const,
      severity: "warning" as const,
      message: `The writer left out ${count} accomplishment${count === 1 ? "" : "s"} selected for this job. ${count === 1 ? "It was" : "They were"} added where ${count === 1 ? "it belongs" : "they belong"} in the words of your career profile: ${added.map(({ action }) => `"${action.value.trim()}"`).join("; ")}. Reword or remove ${count === 1 ? "it" : "them"} in the draft if needed.`,
    },
  ];
}
