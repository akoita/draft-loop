import type { ReviewSection } from "./model.js";

/**
 * Where a line added from an accomplishment goes in the draft (#3877, #3889). A role of the
 * Experience section starts at a paragraph and runs through its bullets to the next paragraph
 * that follows a bullet; a paragraph right under the header is the role's introduction, not a new
 * role. The line follows the role's last line. The role is the one the entry most likely belongs
 * to: its years, the words of its header, and the names the entry and the role's lines share. The
 * person sees the choice and can change it, since a draft's headers are not always well formed.
 */

const significantWord = /[\p{L}\p{N}]{3,}/gu;
const yearPattern = /\b(?:19|20)\d{2}\b/gu;
const presentPattern = /present|current|now|aujourd|ongoing|en cours/iu;
/** A role header as the writer lays it out: "Title | Employer | dates". */
const laidOutHeader = /\|/u;

const plain = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "");

function words(text: string): ReadonlySet<string> {
  return new Set(
    (plain(text).toLowerCase().match(significantWord) ?? []).filter((word) => !/^\d+$/u.test(word)),
  );
}

/** Product, tool and employer names: capitalised words past the first, which opens the sentence. */
function names(text: string): ReadonlySet<string> {
  const found = plain(text).match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return new Set(
    found
      .slice(1)
      .filter((word) => /^\p{Lu}/u.test(word))
      .map((word) => word.toLowerCase()),
  );
}

function years(text: string): { readonly start: number; readonly end: number } | undefined {
  const found = [...text.matchAll(yearPattern)].map((match) => Number(match[0]));
  if (found.length === 0) return undefined;
  return {
    start: Math.min(...found),
    end: presentPattern.test(text) ? 9999 : Math.max(...found),
  };
}

type Block = ReviewSection["blocks"][number];

/** A block the draft really holds: a line recorded in this review is not one yet. */
const inDraft = (block: Block): boolean => block.added?.afterBlockId === undefined;

/** One role of the draft's Experience: its header, and the line a new one follows. */
export interface DraftRole {
  readonly header: string;
  readonly afterBlockId: string;
  /** Every line of the role, header included. */
  readonly text: string;
}

/** The roles of the draft's Experience sections, in reading order. */
export function draftRoles(sections: readonly ReviewSection[]): readonly DraftRole[] {
  const roles: DraftRole[] = [];
  for (const section of sections) {
    if (section.kind !== "experience") continue;
    let current: { header: Block; last: Block; lines: string[]; bullets: number } | undefined;
    const close = () => {
      // Loose text with no bullet under it (a stray skills line) is not a role.
      if (current !== undefined && (current.bullets > 0 || laidOutHeader.test(current.header.text)))
        roles.push({
          header: current.header.text,
          afterBlockId: current.last.id,
          text: current.lines.join("\n"),
        });
      current = undefined;
    };
    for (const block of section.blocks.filter(inDraft)) {
      const startsRole =
        block.type !== "bullet" &&
        (current === undefined || current.bullets > 0 || laidOutHeader.test(block.text));
      if (startsRole) {
        close();
        current = { header: block, last: block, lines: [block.text], bullets: 0 };
        continue;
      }
      if (current === undefined) continue;
      current.last = block;
      current.lines.push(block.text);
      if (block.type === "bullet") current.bullets += 1;
    }
    close();
  }
  return roles;
}

/**
 * The dated header of the job a line of Experience is under; undefined elsewhere. A project told
 * inside a job has a header with no dates of its own, so its lines keep the job's.
 */
export function jobHeaderOf(
  sections: readonly ReviewSection[],
  blockId: string,
): string | undefined {
  for (const section of sections) {
    if (section.kind !== "experience") continue;
    let header: string | undefined;
    for (const block of section.blocks) {
      if (
        block.type !== "bullet" &&
        laidOutHeader.test(block.text) &&
        years(block.text) !== undefined
      )
        header = block.text;
      if (block.id === blockId) return header;
    }
  }
  return undefined;
}

export interface AddedLineAnchor {
  readonly afterBlockId: string;
  /** The role header the line goes under, when one matches the entry. */
  readonly roleHeader?: string;
}

/** How well a role fits an entry; 0 when nothing ties them. */
function roleFit(role: DraftRole, roleTitle: string, entryText: string): number {
  const wanted = words(roleTitle);
  const header = [...words(role.header)].filter((word) => wanted.has(word)).length;
  const lines = words(role.text);
  const named = [...names(entryText)].filter((word) => lines.has(word)).length;
  const entryYears = years(roleTitle);
  const roleYears = years(role.header);
  const sameYears =
    entryYears !== undefined &&
    roleYears !== undefined &&
    entryYears.start <= roleYears.end &&
    roleYears.start <= entryYears.end;
  return 3 * header + 2 * named + (sameYears ? 4 : 0);
}

/** The places a new line can go, one per role, and the one suggested for the entry. */
export interface AddedLinePlaces {
  readonly options: readonly AddedLineAnchor[];
  readonly suggested: AddedLineAnchor;
  /** False when no role fits and the suggestion is only the end of Experience. */
  readonly matched: boolean;
}

/** Where a line built from an entry of `roleTitle` can go; null in an empty draft. */
export function addedLinePlaces(
  sections: readonly ReviewSection[],
  roleTitle: string,
  entryText = "",
): AddedLinePlaces | null {
  const roles = draftRoles(sections);
  const options = roles.map(({ header, afterBlockId }) => ({ afterBlockId, roleHeader: header }));
  let best: { readonly index: number; readonly fit: number } | undefined;
  for (const [index, role] of roles.entries()) {
    const fit = roleFit(role, roleTitle, entryText);
    if (fit > 0 && (best === undefined || fit > best.fit)) best = { index, fit };
  }
  const matched = options[best?.index ?? -1];
  if (matched !== undefined) return { options, suggested: matched, matched: true };
  const lastRole = options.at(-1);
  if (lastRole !== undefined) return { options, suggested: lastRole, matched: false };
  const experience = sections.filter((section) => section.kind === "experience");
  for (const section of [...experience.reverse(), ...[...sections].reverse()]) {
    const last = section.blocks.filter(inDraft).at(-1);
    if (last !== undefined)
      return { options, suggested: { afterBlockId: last.id }, matched: false };
  }
  return null;
}

/** The block a new line built from an entry of `roleTitle` follows; null in an empty draft. */
export function addedLineAnchor(
  sections: readonly ReviewSection[],
  roleTitle: string,
  entryText = "",
): AddedLineAnchor | null {
  const places = addedLinePlaces(sections, roleTitle, entryText);
  if (places === null) return null;
  return places.matched ? places.suggested : { afterBlockId: places.suggested.afterBlockId };
}

/** Share of the shorter line's words both must hold to call two lines the same accomplishment. */
export const similarLineWordShare = 0.6;

/** A line of the draft that already says about what `text` says, lines added here included. */
export function similarDraftLine(
  sections: readonly ReviewSection[],
  text: string,
): string | undefined {
  const wanted = words(text);
  if (wanted.size < 3) return undefined;
  let best: { readonly text: string; readonly share: number } | undefined;
  for (const section of sections) {
    for (const block of section.blocks) {
      if (block.type !== "bullet") continue;
      const held = words(block.text);
      const shared = [...held].filter((word) => wanted.has(word)).length;
      const smaller = Math.min(held.size, wanted.size);
      const share = smaller === 0 ? 0 : shared / smaller;
      if (
        shared >= 3 &&
        share >= similarLineWordShare &&
        (best === undefined || share > best.share)
      )
        best = { text: block.text, share };
    }
  }
  return best?.text;
}

/** A stable, safe id for the line built from one entry, so adding it twice keeps one line. */
export function additionIdForEntry(entryId: string): string {
  let hash = 0x811c9dc5;
  let second = 0x1b873593;
  for (const character of entryId) {
    const code = character.codePointAt(0) ?? 0;
    hash = Math.imul(hash ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b) + 0x9e3779b9;
  }
  const hex = (value: number) => (value >>> 0).toString(16).padStart(8, "0");
  return `e-${hex(hash)}${hex(second)}`;
}
