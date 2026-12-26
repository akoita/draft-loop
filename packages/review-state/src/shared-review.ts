import type { RunReview, RunReviewDraft, RunReviewSection } from "@draft-loop/application";
import type { ReviewShareOptions, SharedReview } from "@draft-loop/schemas/review-share";

import { readableFindingMessage } from "./finding-message.js";

/** What stands in for a contact detail the person did not share. */
export const hiddenDetail = "•••";

const email = /[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/giu;
const address = /(?:https?:\/\/|www\.)[^\s|<>()]+/giu;
/** A site written without its scheme, such as `linkedin.com/in/name` or `name.dev/cv`. */
const bareAddress =
  /\b(?:(?:[a-z]{2,3}\.)?(?:linkedin|github|gitlab|behance|dribbble|medium|x|twitter)\.(?:com|io|net)\b(?:\/[^\s|<>()]*)?|(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s|<>()]*)/giu;
const digitRun = /\+?\(?\d[\d\s().\u00a0-]{6,}\d/gu;

/** A run of digits that reads as a phone number, not as years, dates or an amount. */
function isPhone(run: string): boolean {
  const digits = run.replace(/\D/gu, "").length;
  if (digits < 8 || digits > 15) return false;
  if (run.startsWith("+")) return true;
  if (/^\(?\d{3}\)?[\s.\u00a0-]?\d{3}[\s.\u00a0-]\d{4}$/u.test(run)) return true;
  return /^\(?0/u.test(run) && digits >= 9 && !/(?<!\d)(?:19|20)\d{2}(?!\d)/u.test(run);
}

/** Replaces the emails, phone numbers and addresses of a text; a street or a city is not seen. */
export function withoutContactDetails(text: string): string {
  return text
    .replace(email, hiddenDetail)
    .replace(address, hiddenDetail)
    .replace(bareAddress, hiddenDetail)
    .replace(digitRun, (run) => (isPhone(run) ? hiddenDetail : run));
}

/** The header's first line up to a `|`: the name, with the contact details beside it left out. */
function headline(section: RunReviewSection): string {
  const [first = ""] = (section.blocks[0]?.text ?? "").split(/\r?\n|\|/u);
  return first.trim();
}

/** The name on the CV: a short headline without digits. */
function candidateName(draft: RunReviewDraft): string | null {
  const header = draft.sections.find(({ kind }) => kind === "header");
  if (header === undefined) return null;
  const name = withoutContactDetails(headline(header));
  const words = name.split(/\s+/u).filter((word) => word !== "").length;
  return words === 0 || words > 6 || name.length > 120 || /\d|•/u.test(name) ? null : name;
}

export interface SharedReviewInput {
  readonly review: RunReview;
  readonly draft: RunReviewDraft;
  readonly job: string | null;
  readonly shows: ReviewShareOptions;
}

/**
 * The copy of a review a reader sees (ADR 0011, D7): the draft's text and the findings, with only
 * what the person switched on. The header keeps nothing but the name unless contact details are
 * shown, since an address or a city has no shape a pattern could find. It never holds a source
 * file's name, a claim, a score or an internal id of the run.
 */
export function buildSharedReview({ review, draft, job, shows }: SharedReviewInput): SharedReview {
  const shown = (text: string) => (shows.contactDetails ? text : withoutContactDetails(text));
  const quotes = new Map(
    draft.claims.map(({ id, evidence }) => [id, evidence.map(({ excerpt }) => excerpt)]),
  );
  const labels = {
    requirements: new Map(
      review.findings.flatMap(({ requirement }) =>
        requirement?.text === undefined ? [] : [[requirement.id, requirement.text] as const],
      ),
    ),
    claims: new Map(draft.claims.map(({ id, text }) => [id, text])),
  };
  const sectionIds = new Map(draft.sections.map(({ id }, index) => [id, `s${index + 1}`]));
  return {
    candidateName: candidateName(draft),
    job: job === null ? null : shown(job),
    version: draft.version,
    shows,
    sections: draft.sections.map((section, sectionIndex) => {
      const nameOnly = section.kind === "header" && !shows.contactDetails;
      const blocks = nameOnly
        ? section.blocks.slice(0, 1).map((block) => ({ ...block, text: headline(section) }))
        : section.blocks;
      return {
        id: `s${sectionIndex + 1}`,
        title: shown(section.title),
        kind: section.kind,
        blocks: blocks.map((block, blockIndex) => {
          const behind = [...new Set(block.claimIds.flatMap((id) => quotes.get(id) ?? []))];
          return {
            id: `s${sectionIndex + 1}b${blockIndex + 1}`,
            type: block.type,
            text: shown(block.text),
            ...(shows.evidenceQuotes && !nameOnly && behind.length > 0
              ? { quotes: behind.map(shown) }
              : {}),
          };
        }),
      };
    }),
    findings: review.findings.map((finding, index) => {
      const sectionId =
        finding.sectionId === undefined ? undefined : sectionIds.get(finding.sectionId);
      return {
        id: `f${index + 1}`,
        code: finding.code,
        severity: finding.severity,
        message: shown(readableFindingMessage(finding.message, labels)),
        ...(sectionId === undefined ? {} : { sectionId }),
        ...(finding.requirement?.text === undefined
          ? {}
          : { requirement: shown(finding.requirement.text) }),
        ...(shows.decisions ? { decision: finding.decision } : {}),
        ...(shows.decisions && finding.rationale !== undefined
          ? { reason: shown(finding.rationale) }
          : {}),
      };
    }),
  };
}
