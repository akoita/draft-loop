import type { ReviewSection } from "./model.js";

/**
 * Where a line added from an accomplishment goes in the draft (#3877). A role header of the
 * Experience section is a paragraph; the bullets under it run to the next paragraph. The line
 * follows the last bullet of the role whose header shares the most words with the entry's role,
 * else the last line of Experience, else the last line of the draft.
 */

const significantWord = /[\p{L}\p{N}]{3,}/gu;

function words(text: string): ReadonlySet<string> {
  return new Set(
    (
      text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(significantWord) ?? []
    ).filter((word) => !/^\d{1,3}$/u.test(word)),
  );
}

/** A block the draft really holds: a line recorded in this review is not one yet. */
const inDraft = (block: ReviewSection["blocks"][number]): boolean =>
  block.added?.afterBlockId === undefined;

export interface AddedLineAnchor {
  readonly afterBlockId: string;
  /** The role header the line goes under, when one matches the entry's role. */
  readonly roleHeader?: string;
}

/** The block a new line built from an entry of `roleTitle` follows; null in an empty draft. */
export function addedLineAnchor(
  sections: readonly ReviewSection[],
  roleTitle: string,
): AddedLineAnchor | null {
  const wanted = words(roleTitle);
  let best: { readonly anchor: AddedLineAnchor; readonly shared: number } | undefined;
  const experience = sections.filter((section) => section.kind === "experience");
  for (const section of experience) {
    const blocks = section.blocks.filter(inDraft);
    for (const [index, header] of blocks.entries()) {
      if (header.type === "bullet") continue;
      const shared = [...words(header.text)].filter((word) => wanted.has(word)).length;
      if (shared === 0 || (best !== undefined && shared <= best.shared)) continue;
      let last = header;
      for (const block of blocks.slice(index + 1)) {
        if (block.type !== "bullet") break;
        last = block;
      }
      best = { anchor: { afterBlockId: last.id, roleHeader: header.text }, shared };
    }
  }
  if (best !== undefined) return best.anchor;
  for (const section of [...experience.reverse(), ...[...sections].reverse()]) {
    const last = section.blocks.filter(inDraft).at(-1);
    if (last !== undefined) return { afterBlockId: last.id };
  }
  return null;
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
