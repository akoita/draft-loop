import {
  ApiRequestError,
  type ApiSchemas,
  describeError,
} from "@draft-loop/client-core/api-client";
import { refusalText } from "@draft-loop/client-core/refusal-text";
import { t } from "@lingui/core/macro";
import { interviewGuideMarkdown } from "./interview-guide-model.js";

/**
 * The web's application material (#2217): what the prepare panel says before the first draft,
 * how it explains a refusal, and the Markdown it downloads. Pure, so it is tested without a page.
 */

export type ApplicationMaterialKind = ApiSchemas["ApplicationMaterialRequestInput"]["kind"];
export type ApplicationMaterialDraft = ApiSchemas["ApplicationMaterialDraft"];
/** A saved draft's kind: a new draft's kind, or an interview preparation guide (#2615). */
export type SavedApplicationMaterialKind = ApplicationMaterialDraft["kind"];
export type ApplicationMaterialGuidance = NonNullable<
  ApiSchemas["ApplicationMaterialRequestInput"]["guidance"]
>;

export type ApplicationMaterialModel = ApiSchemas["ApplicationMaterialModels"]["models"][number];

const modelNames: Readonly<Record<string, string>> = {
  "claude-sonnet-5-5": "Claude Sonnet",
  "claude-haiku-5-5": "Claude Haiku",
};

/** A model as the picker names it: its name, whether it is the default, and its cost. */
export function applicationMaterialModelLabel(model: ApplicationMaterialModel): string {
  const name = modelNames[model.model_id] ?? model.model_id;
  const role = model.default ? t`best writing` : t`economy`;
  if (model.estimated_cost_usd === undefined) return `${name} (${role})`;
  if (model.estimated_cost_usd < 0.01) return t`${name} (${role}), under US$0.01 a draft`;
  const cost = `US$${model.estimated_cost_usd.toFixed(2)}`;
  return t`${name} (${role}), about ${cost} a draft`;
}

export const applicationMaterialToneLabels = (): Readonly<
  Record<NonNullable<ApplicationMaterialGuidance["tone"]>, string>
> => ({ formal: t`Formal`, warm: t`Warm`, direct: t`Direct` });

export const applicationMaterialLengthLabels = (): Readonly<
  Record<NonNullable<ApplicationMaterialGuidance["length"]>, string>
> => ({ short: t`Short`, standard: t`Standard`, long: t`Long` });

/**
 * The guidance the request carries for one kind: empty fields left out, and no addressee for
 * interview questions. Undefined when the candidate gave none.
 */
export function applicationMaterialGuidanceFor(
  kind: ApplicationMaterialKind,
  guidance: ApplicationMaterialGuidance,
): ApplicationMaterialGuidance | undefined {
  const emphasis = guidance.emphasis?.trim();
  const addressee = kind === "cover-letter" ? guidance.addressee?.trim() : undefined;
  const chosen: ApplicationMaterialGuidance = {
    ...(emphasis ? { emphasis } : {}),
    ...(guidance.tone === undefined ? {} : { tone: guidance.tone }),
    ...(guidance.length === undefined ? {} : { length: guidance.length }),
    ...(addressee ? { addressee } : {}),
  };
  return Object.keys(chosen).length === 0 ? undefined : chosen;
}

export const applicationMaterialKindLabels = (): Readonly<
  Record<SavedApplicationMaterialKind, string>
> => ({
  "cover-letter": t`Cover letter`,
  "interview-questions": t`Interview questions`,
  "interview-guide": t`Interview preparation guide`,
  "cover-letter-kit": t`Cover letter writing kit`,
});

/** The Draft button names the open tab, so it reads as that tab's action (#2595). */
export function applicationMaterialDraftLabel(
  kind: SavedApplicationMaterialKind,
  drafted: boolean,
): string {
  if (kind === "cover-letter") return drafted ? t`Draft a new cover letter` : t`Draft cover letter`;
  if (kind === "interview-guide") {
    return drafted ? t`Draft a new interview guide` : t`Draft interview guide`;
  }
  return drafted ? t`Draft new interview questions` : t`Draft interview questions`;
}

/**
 * Why a letter names no employer or no dates (#2725): the career record held none when it was
 * drafted. Says what to add, so the gap is not taken for a fault of the draft.
 */
export function recordGapsNotice(gaps: readonly ("employer" | "dates")[]): string {
  const employer = gaps.includes("employer");
  const dates = gaps.includes("dates");
  if (employer && dates) {
    return t`Your career record holds no employer and no dates, so this letter names neither. Add your CV in Career evidence, or rebuild your profile if the CV is already there, then draft again.`;
  }
  if (employer) {
    return t`Your career record holds no employer, so this letter names none. Add your CV in Career evidence, or rebuild your profile if the CV is already there, then draft again.`;
  }
  return t`Your career record holds no dates, so this letter gives none. Add your CV in Career evidence, or rebuild your profile if the CV is already there, then draft again.`;
}

/** Named before the first draft: what goes to Anthropic, and what never does. */
export const applicationMaterialDisclosure = () =>
  t`Drafting sends this application's job requirements and the facts in your career profile to Anthropic (Claude). Your name and contact details are never sent. Each draft is saved with this application, where you can reopen or delete it.`;

const refusals = (): Readonly<Record<string, string>> => ({
  material_model_unavailable: t`Drafting is not available on this server: it has no Claude route. The rest of the application works as before.`,
  consent_required: t`Record permission to send career material to Anthropic in this record's consent, then draft again.`,
  no_citable_facts: t`Your career profile has no fact a draft could cite yet. Build or review the profile first.`,
  invalid_draft: t`The draft cited something your record does not support, so it was refused. Try again, or add the missing facts to your record.`,
  cost_cap_reached: t`This draft would pass the server's cost cap for one request.`,
  material_model_failed: t`The model's answer could not be used, so nothing was drafted. Try again.`,
  material_quarantined: t`The job post was quarantined by injection screening. Release or replace it before drafting.`,
  material_unscreened: t`The job post has not been screened yet. Save the brief again to screen it.`,
});

/**
 * How a saved version is named in the version list: when it was drafted and by which model, in
 * the reader's locale. A draft from a server that keeps none has no time and is named "Unsaved".
 */
export function applicationMaterialVersionLabel(
  draft: ApplicationMaterialDraft,
  options: { readonly locale?: string; readonly timeZone?: string } = {},
): string {
  if (draft.created_at === undefined) return t`Unsaved draft`;
  const when = new Intl.DateTimeFormat(options.locale, {
    dateStyle: "medium",
    timeStyle: "short",
    ...(options.timeZone === undefined ? {} : { timeZone: options.timeZone }),
  }).format(new Date(draft.created_at));
  if (draft.based_on === undefined) return `${when} · ${draft.model.model}`;
  return draft.critic_findings === undefined
    ? t`${when} · edited by you`
    : t`${when} · revised after the critic's check`;
}

export type ApplicationMaterialReview = ApiSchemas["ApplicationMaterialReview"];

/**
 * What the panel says once a cover letter's critic pass ended (#2526); undefined when there is
 * nothing to say, as for a pass that was skipped.
 */
export function applicationMaterialReviewNote(
  review: ApplicationMaterialReview,
): string | undefined {
  if (review.status === "failed") {
    return t`The critic's check did not finish, so your letter stands as drafted.`;
  }
  if (review.status !== "done") return undefined;
  switch (review.outcome) {
    case "revised":
      return t`The critic flagged sentences that read as machine-written. The revised version is open; your first draft stays in the version list.`;
    case "clean":
      return t`The critic found no sentence that reads as machine-written.`;
    case "kept":
      return t`The critic flagged sentences, but the rewrite cited something your record does not support, so your letter stands as drafted.`;
    default:
      return undefined;
  }
}

export type ApplicationMaterialTell = NonNullable<ApplicationMaterialDraft["tells"]>[number];

/** Why a sentence was flagged, in the candidate's words. */
export function applicationMaterialTellReason(tell: ApplicationMaterialTell): string {
  switch (tell.code) {
    case "stock_phrase":
      return t`Stock phrase "${tell.match ?? ""}": say it in your own words.`;
    case "heavy_dashes":
      return t`Dashes are used often in this letter: try a full stop or a comma.`;
    case "list_of_three":
      return t`A list of three ("${tell.match ?? ""}") reads as a formula: keep the one that matters.`;
    case "mirrored_openings":
      return t`This paragraph opens like an earlier one: vary the start.`;
    case "word_count":
      return t`The letter has ${tell.match ?? ""} words: aim for 250 to 350.`;
  }
}

/** What to tell the candidate when the draft is refused; the API's words for any other code. */
export function applicationMaterialProblem(error: unknown): string {
  if (error instanceof ApiRequestError) {
    // A bare status gets the shared words saying whether it recovers; other codes keep the API's.
    if (error.code === "unreadable-error") return refusalText(error);
    return refusals()[error.code] ?? error.message;
  }
  return describeError(error);
}

/** The file name the download is saved under. */
export function applicationMaterialFileName(
  kind: SavedApplicationMaterialKind,
  format: "md" | "docx" | "pdf" = "md",
): string {
  return `${kind}.${format}`;
}

/**
 * The draft as Markdown: each paragraph or question with its talking point, and the facts it
 * cites under it, so the candidate can check every claim before using the text.
 */
export function applicationMaterialMarkdown(draft: ApplicationMaterialDraft): string {
  if (draft.kind === "interview-guide") {
    return [
      interviewGuideMarkdown(draft, applicationMaterialKindLabels()[draft.kind]).trimEnd(),
      "",
      `_Drafted by ${draft.model.model} (${draft.model.provider}). Check before use._`,
      "",
    ].join("\n");
  }
  const lines = [`# ${applicationMaterialKindLabels()[draft.kind]}`, ""];
  draft.items.forEach((item, index) => {
    if (draft.kind === "interview-questions") {
      lines.push(`## ${index + 1}. ${item.question}`, "");
    }
    lines.push(item.text, "");
    lines.push(
      ...item.citations.map((citation) => `> Source: ${citation.text}`),
      ...(item.company_citations ?? []).map((citation) => `> About the company: ${citation.text}`),
      "",
    );
  });
  lines.push(`_Drafted by ${draft.model.model} (${draft.model.provider}). Check before use._`, "");
  return lines.join("\n");
}

/**
 * Which career profile version a new draft used, when that needs saying (#2816): a newer profile
 * draft waits for review, or no version is reviewed yet. Undefined otherwise.
 */
export function careerProfileSourceNotice(
  source:
    | {
        readonly version: number;
        readonly reviewed: boolean;
        readonly newer_draft_waiting: boolean;
      }
    | undefined,
): string | undefined {
  if (source === undefined) return undefined;
  if (!source.reviewed) {
    return t`This draft uses your career profile before it was reviewed. Review it on the Career profile page, then draft again.`;
  }
  if (source.newer_draft_waiting) {
    return t`This draft uses your reviewed career profile, version ${source.version}. A newer version waits for review on the Career profile page; it is used once you review it.`;
  }
  return undefined;
}
