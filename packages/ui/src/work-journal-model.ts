import { plural, t } from "@lingui/core/macro";

import type { ProjectCardView } from "./project-card-facts.js";
/**
 * The Work journal review's view model (#2024): the notes an agent recorded, as the candidate
 * reviews them on the Career evidence page. It only arranges what the API returns; the server
 * checks every edit, merges the content and refuses what screening holds.
 */

export type WorkJournalStatus = "pending" | "approved" | "merged" | "discarded";
export type WorkJournalTier = "normal" | "sensitive" | "never-share";
export type WorkJournalRole = "designed" | "implemented" | "directed" | "reviewed";

/** A note's content as the API returns and takes it. */
export interface WorkJournalContent {
  readonly title: string;
  readonly summary: string;
  readonly period: { readonly start: string; readonly end?: string };
  readonly project: {
    readonly name: string;
    readonly visibility: "public" | "private" | "unknown";
    readonly repository?: string;
  };
  readonly technologies: readonly string[];
  readonly category: string;
  readonly candidate_role: readonly WorkJournalRole[];
  readonly links: readonly { readonly kind: string; readonly url: string }[];
  readonly metrics: readonly { readonly description: string; readonly how_measured?: string }[];
  /** What the work came to; absent means it shipped (#3450). */
  readonly outcome?: WorkJournalOutcome | undefined;
  /** How work that did not ship was checked. */
  readonly verified_by?: string | undefined;
}

export type WorkJournalOutcome = "shipped" | "fixed" | "diagnosed" | "configured" | "decided";

/** How a note without a pull request reads on the review list (#3453). */
export interface WorkJournalOutcomeView {
  readonly outcome: Exclude<WorkJournalOutcome, "shipped">;
  readonly label: string;
  /** "Verified by: ...", when the note says how. */
  readonly proof: string | null;
}

const outcomeLabels = (): Readonly<Record<Exclude<WorkJournalOutcome, "shipped">, string>> => ({
  fixed: t`Fixed, no pull request`,
  diagnosed: t`Diagnosed`,
  configured: t`Set up`,
  decided: t`Decided`,
});

/** The outcome badge and proof line of work without a pull request; null for shipped work. */
export function workJournalOutcome(content: WorkJournalContent): WorkJournalOutcomeView | null {
  if (content.outcome === undefined || content.outcome === "shipped") return null;
  const verifiedBy = content.verified_by;
  return {
    outcome: content.outcome,
    label: outcomeLabels()[content.outcome],
    proof: verifiedBy === undefined ? null : t`Verified by: ${verifiedBy}`,
  };
}

/** A stored note, with only the fields the review shows or sends back. */
export interface WorkJournalReviewNote {
  readonly id: string;
  readonly status: WorkJournalStatus;
  readonly content: WorkJournalContent;
  readonly possible_duplicate_of: readonly string[];
  readonly screening: { readonly verdict: "clear" | "flagged" | "unscreened" };
  readonly created_at: string;
  /** Set when the note is a project card about one code repository (#2895). */
  readonly project_card?: ProjectCardView | undefined;
  /** The agent token that filed the note, when one did. */
  readonly agent_token_id?: string | undefined;
  /** The agent tokens that amended it since. */
  readonly amended_by_agent_token_ids?: readonly string[] | undefined;
}

/** Agent token names by token id, as Settings' Agents list labels them. */
export type WorkJournalAgentNames = ReadonlyMap<string, string>;

/**
 * Which agents sent a note, in words; null when the owner filed it. A token the host can name
 * shows by its name, such as "Claude Code on my laptop"; any other by its id.
 */
export function workJournalProvenance(
  note: WorkJournalReviewNote,
  names: WorkJournalAgentNames = new Map(),
): string | null {
  const amending = (note.amended_by_agent_token_ids ?? []).filter(
    (id) => id !== note.agent_token_id,
  );
  if (note.agent_token_id === undefined && amending.length === 0) return null;
  const filer = note.agent_token_id === undefined ? undefined : names.get(note.agent_token_id);
  const filed =
    note.agent_token_id === undefined
      ? t`Filed without an agent token`
      : filer === undefined
        ? t`Filed by agent token ${note.agent_token_id}`
        : t`Filed by ${filer}`;
  const amenders = amending.map((id) => names.get(id) ?? id).join(", ");
  return amending.length === 0 ? `${filed}.` : `${filed}; amended by ${amenders}.`;
}

/** What the review sends to the API's review route. */
export type WorkJournalReviewAction =
  | {
      readonly action: "approve";
      readonly knowledge_base_id: string;
      readonly tier?: WorkJournalTier;
    }
  | { readonly action: "edit"; readonly content: WorkJournalContent }
  | { readonly action: "merge"; readonly into: string; readonly keep_summary?: "into" | "this" }
  | { readonly action: "discard" };

export interface WorkJournalScreeningView {
  readonly kind: "clear" | "flagged" | "unscreened";
  /** Text first; colour only adds to it. */
  readonly label: string;
  /** Held back: the note can be edited or discarded, never approved, until it screens clear. */
  readonly held: boolean;
}

const roleLabels = (): Readonly<Record<WorkJournalRole, string>> => ({
  designed: t`Designed`,
  implemented: t`Implemented`,
  directed: t`Directed`,
  reviewed: t`Reviewed`,
});

export function workJournalRoleLabel(role: WorkJournalRole): string {
  return roleLabels()[role];
}

export function workJournalPeriod(period: WorkJournalContent["period"]): string {
  return period.end === undefined || period.end === period.start
    ? period.start
    : `${period.start} to ${period.end}`;
}

export function workJournalScreening(
  screening: WorkJournalReviewNote["screening"],
): WorkJournalScreeningView {
  switch (screening.verdict) {
    case "clear":
      return { kind: "clear", label: t`Screened: clear`, held: false };
    case "flagged":
      return { kind: "flagged", label: t`Quarantined: flagged`, held: true };
    case "unscreened":
      return { kind: "unscreened", label: t`Quarantined: not screened`, held: true };
  }
}

/** One pending note on the review list, with the pending notes it likely repeats. */
export interface WorkJournalReviewItem {
  readonly note: WorkJournalReviewNote;
  readonly duplicates: readonly WorkJournalReviewNote[];
}

/** The pending notes, newest first, each with its pending likely duplicates side by side. */
export function workJournalReviewItems(
  notes: readonly WorkJournalReviewNote[],
): WorkJournalReviewItem[] {
  const pending = notes.filter((note) => note.status === "pending");
  const byId = new Map(pending.map((note) => [note.id, note]));
  return [...pending]
    .sort((left, right) => right.created_at.localeCompare(left.created_at))
    .map((note) => {
      const duplicates = note.possible_duplicate_of.flatMap((id) => {
        const other = byId.get(id);
        return other === undefined ? [] : [other];
      });
      return { note, duplicates };
    });
}

/** The fields the edit form changes; the rest of the content is sent back unchanged. */
export interface WorkJournalEditDraft {
  readonly title: string;
  readonly summary: string;
  /** Comma-separated. */
  readonly technologies: string;
  readonly roles: readonly WorkJournalRole[];
  readonly visibility: WorkJournalContent["project"]["visibility"];
}

export function workJournalEditDraft(content: WorkJournalContent): WorkJournalEditDraft {
  return {
    title: content.title,
    summary: content.summary,
    technologies: content.technologies.join(", "),
    roles: content.candidate_role,
    visibility: content.project.visibility,
  };
}

/** The edited content, or why the form cannot be sent; the server checks the rest. */
export function workJournalEditedContent(
  content: WorkJournalContent,
  draft: WorkJournalEditDraft,
): { readonly content: WorkJournalContent } | { readonly problem: string } {
  const technologies = [
    ...new Set(
      draft.technologies
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item.length > 0),
    ),
  ];
  if (draft.title.trim().length === 0) return { problem: t`Give the note a title.` };
  if (draft.summary.trim().length === 0) return { problem: t`Keep a summary of the work.` };
  if (technologies.length === 0) return { problem: t`Name at least one technology.` };
  if (draft.roles.length === 0) return { problem: t`Choose what the candidate did.` };
  return {
    content: {
      ...content,
      title: draft.title.trim(),
      summary: draft.summary.trim(),
      technologies,
      candidate_role: draft.roles,
      project: { ...content.project, visibility: draft.visibility },
    },
  };
}

const refusals = (): Readonly<Record<string, string>> => ({
  note_quarantined: t`Screening holds this note. Edit it or discard it; it cannot be approved.`,
  note_not_pending: t`This note was already reviewed. Reload to see its status.`,
  note_not_found: t`This note is gone. Reload the list.`,
  approval_unavailable: t`This server cannot turn notes into career evidence yet.`,
  invalid_note: t`The server refused the edit. Check the title, summary and technologies.`,
  secret_like_content: t`The edit looks like it holds a key or password. Remove it and save again.`,
  internal_identifier: t`The edit names an internal address, host or cloud resource. Describe it in general terms and save again.`,
  outcome_without_proof: t`Work that did not ship needs a line on how it was verified.`,
});

/** What to tell the candidate when the API refuses a review, from its content-free code. */
export function workJournalRefusal(code: string, message: string): string {
  return refusals()[code] ?? message;
}

/** A note the person approved, and what the server says it changed in the career profile. */
export interface WorkJournalApproved {
  readonly title: string;
  readonly profile?:
    | {
        readonly status: "added" | "nothing-new" | "no-profile" | "withheld";
        readonly added?: number | undefined;
        readonly disagreements?:
          | readonly { readonly found: string; readonly profile: string }[]
          | undefined;
      }
    | undefined;
}

export function workJournalApprovedText(profile: WorkJournalApproved["profile"]): string {
  switch (profile?.status) {
    case "added":
      return plural(profile.added ?? 0, {
        one: "# fact was added to your career profile.",
        other: "# facts were added to your career profile.",
      });
    case "nothing-new":
      return t`It added nothing to your career profile.`;
    case "no-profile":
      return t`Its facts join your career profile when you build it.`;
    case "withheld":
      return t`It is kept as evidence, but its sensitivity keeps it out of your career profile.`;
    case undefined:
      return t`It is now part of your career evidence.`;
  }
}
