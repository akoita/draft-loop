import { detectTextLanguage } from "@draft-loop/domain/document-language";
import type { DraftArtifact } from "@draft-loop/schemas";

import type { SelectionFill } from "./cv-selection-fill.js";
import {
  carriedWordShare,
  citesExcerpt,
  countsForPresence,
  significantWords,
} from "./cv-selection-presence.js";
import { numbersOf } from "./cv-selection-presence-qualifiers.js";

/*
 * When a draft already says a chosen accomplishment although their words do not match (#4000): the
 * draft is in another language than the profile, or the app just added the same work in another
 * wording. Adding the line again would repeat it.
 */

const baseLanguage = (language: string | undefined) =>
  language?.trim().toLowerCase().split(/[-_]/u)[0] || undefined;

/**
 * The entries written in another language than the draft, and which of those a line of the draft
 * already cites. Words cannot be compared across languages, so the citation decides.
 */
export function entriesInOtherLanguage(
  fills: readonly SelectionFill[],
  artifact: DraftArtifact,
): { readonly foreign: ReadonlySet<string>; readonly cited: ReadonlySet<string> } {
  const none = { foreign: new Set<string>(), cited: new Set<string>() };
  // One line is too short to tell its language, so the entries are read together.
  const profile = detectTextLanguage(fills.map(({ action }) => action.value).join("\n"))?.code;
  const body = artifact.sections.flatMap(({ blocks }) => blocks.map(({ text }) => text));
  const draft = detectTextLanguage(body.join("\n"))?.code ?? baseLanguage(artifact.language);
  if (profile === undefined || draft === undefined) return none;
  const foreign = fills.filter(
    ({ action }) => (detectTextLanguage(action.value)?.code ?? profile) !== draft,
  );
  if (foreign.length === 0) return none;
  const counted = new Set(
    artifact.sections.filter(countsForPresence).flatMap(({ blocks }) => blocks.map(({ id }) => id)),
  );
  const excerpts = artifact.claims
    .filter(({ blockId }) => counted.has(blockId))
    .flatMap(({ evidence }) => evidence.map(({ excerpt }) => excerpt));
  return {
    foreign: new Set(foreign.map(({ id }) => id)),
    cited: new Set(
      foreign
        .filter(({ evidence }) =>
          evidence.some(({ excerpt }) => excerpts.some((held) => citesExcerpt(excerpt, held))),
        )
        .map(({ id }) => id),
    ),
  };
}

/** Fewer telling words than this say too little to call two lines the same accomplishment. */
const minimumSharedWords = 3;

/** Whether two chosen entries word the same work of one role, or of one passage, differently. */
export function sayTheSame(left: SelectionFill, right: SelectionFill): boolean {
  const sameWork =
    (left.subjectId !== undefined && left.subjectId === right.subjectId) ||
    left.evidence.some(({ excerpt }) =>
      right.evidence.some((other) => citesExcerpt(excerpt, other.excerpt)),
    );
  if (!sameWork) return false;
  const figures = [numbersOf(left.action.value), numbersOf(right.action.value)] as const;
  if (figures[0].size > 0 && figures[1].size > 0) {
    if (![...figures[0]].some((figure) => figures[1].has(figure))) return false;
  }
  const words = significantWords(left.action.value);
  const others = new Set(significantWords(right.action.value));
  const smaller = Math.min(words.length, others.size);
  if (smaller < minimumSharedWords) return false;
  return words.filter((word) => others.has(word)).length / smaller >= carriedWordShare;
}
