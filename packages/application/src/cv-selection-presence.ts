import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";

import {
  distinctiveRoleWords,
  isRoleHeaderLine,
  negatesAction,
  numbersOf,
  underAnotherRole,
} from "./cv-selection-presence-qualifiers.js";

/*
 * Which kept selection entries a draft carries (#3571), read without a model. An entry is
 * carried by a block that holds most of the significant words of its action, or by a block that
 * holds a fair share of them and cites evidence whose excerpt contains the entry's quoted action
 * excerpt, or is contained in it. A cited chunk alone is not enough: several accomplishments can
 * share one chunk, and a block that uses one of them does not carry the others. Header and skills-like sections never count, so a keyword list does not
 * stand in for an accomplishment. Counts only: nothing is recorded.
 *
 * Word overlap alone is not proof (#3783): the matcher tells a verified match from a possible one
 * and from an unresolved citation, and gives no credit to a negated or wrong-role statement.
 */

/** The share of an action's significant words one block must hold. */
export const carriedWordShare = 0.6;

/** The share a block citing the entry's own excerpt must hold. */
export const citedWordShare = 0.35;

/** Excerpts shorter than this many characters are too generic to match on. */
const minimumExcerptLength = 24;

const ignoredSectionKinds = new Set(["header", "skills", "certifications", "languages"]);

interface DraftShape {
  readonly sections: readonly {
    readonly id: string;
    readonly kind: string;
    readonly blocks: readonly {
      readonly id: string;
      readonly text: string;
      readonly type?: string;
    }[];
  }[];
  readonly claims: readonly {
    readonly blockId: string;
    readonly evidence: readonly { readonly excerpt: string }[];
  }[];
}

function normalized(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Words of at least four characters: short words say little about which accomplishment it is. */
export function significantWords(text: string): string[] {
  return [
    ...new Set(
      normalized(text)
        .split(" ")
        .filter((word) => word.length >= 4),
    ),
  ];
}

function excerptMatches(entryExcerpt: string, cited: string): boolean {
  if (entryExcerpt.length < minimumExcerptLength || cited.length < minimumExcerptLength) {
    return false;
  }
  return entryExcerpt.includes(cited) || cited.includes(entryExcerpt);
}

/** Whether two excerpts are the same passage of the candidate's material, one within the other. */
export const citesExcerpt = (left: string, right: string): boolean =>
  excerptMatches(normalized(left), normalized(right));

/** Whether a section can state an accomplishment: a header or a keyword list never does. */
export const countsForPresence = (section: { readonly kind: string }): boolean =>
  !ignoredSectionKinds.has(section.kind);

/** How surely a draft states an entry (#3783); see `entryPresenceInDraft`. */
export type EntryPresence = "verified" | "possible" | "unresolved" | "absent";

const presenceRank: Record<EntryPresence, number> = {
  absent: 0,
  unresolved: 1,
  possible: 2,
  verified: 3,
};

/** An entry as the matcher reads it; `role` is its role's label when the caller knows it. */
export type PresenceEntry = Pick<AccomplishmentLedgerEntry, "id" | "action"> & {
  readonly role?: string;
};

/**
 * How surely the draft states each entry, read without a model:
 *
 * - `verified`: a block holds a fair share of the action's words and its numbers, and cites
 *   evidence that holds the entry's quoted excerpt.
 * - `possible`: a block holds most of the action's words, but no citation ties it to the entry,
 *   or it leaves out a number the action states.
 * - `unresolved`: a block cites the entry's excerpt in other words, as a translation does. The
 *   same citation serves every accomplishment of a shared excerpt, so it proves nothing alone.
 * - `absent`: no block states it.
 *
 * A block that negates the action, or that sits under another role's header line, gives no
 * credit at all. Header and skills-like sections never count.
 */
export function entryPresenceInDraft(
  entries: readonly PresenceEntry[],
  draft: DraftShape,
): ReadonlyMap<string, EntryPresence> {
  const excerptsByBlock = new Map<string, string[]>();
  for (const claim of draft.claims) {
    const list = excerptsByBlock.get(claim.blockId) ?? [];
    list.push(...claim.evidence.map(({ excerpt }) => normalized(excerpt)));
    excerptsByBlock.set(claim.blockId, list);
  }
  const roleWords = distinctiveRoleWords(entries);
  const blocks = draft.sections.filter(countsForPresence).flatMap((section) => {
    let header: ReadonlySet<string> | undefined;
    return section.blocks.map((block) => {
      const words = new Set(significantWords(block.text));
      if (isRoleHeaderLine(block)) header = words;
      return {
        words,
        header,
        text: block.text,
        numbers: numbersOf(block.text),
        excerpts: excerptsByBlock.get(block.id) ?? [],
      };
    });
  });
  const presence = new Map<string, EntryPresence>();
  for (const entry of entries) {
    const { action } = entry;
    const wanted = significantWords(action.value);
    if (wanted.length === 0) continue;
    const excerpt = action.basis === "quoted" ? normalized(action.excerpt) : undefined;
    const wantedWords = new Set(wanted);
    const numbers = [...numbersOf(action.value)];
    let best: EntryPresence = "absent";
    for (const block of blocks) {
      if (negatesAction(block.text, wantedWords)) continue;
      if (underAnotherRole(entry.role, block.header, roleWords)) continue;
      const share = wanted.filter((word) => block.words.has(word)).length / wanted.length;
      const cited =
        excerpt !== undefined && block.excerpts.some((held) => excerptMatches(excerpt, held));
      const complete = numbers.every((number) => block.numbers.has(number));
      const found: EntryPresence =
        cited && share >= citedWordShare
          ? complete
            ? "verified"
            : "possible"
          : share >= carriedWordShare
            ? "possible"
            : cited
              ? "unresolved"
              : "absent";
      if (presenceRank[found] > presenceRank[best]) best = found;
    }
    presence.set(entry.id, best);
  }
  return presence;
}

/**
 * The ids of the given entries the draft carries: those it states for sure or possibly. An
 * unresolved citation is not carried.
 */
export function entriesCarriedByDraft(
  entries: readonly PresenceEntry[],
  draft: DraftShape,
): ReadonlySet<string> {
  return new Set(
    [...entryPresenceInDraft(entries, draft)]
      .filter(([, found]) => found === "verified" || found === "possible")
      .map(([id]) => id),
  );
}

/**
 * The ledger entry a short text states, such as an omission's quoted accomplishment (#3581):
 * the entry whose action words the text holds the largest share of, at least `carriedWordShare`.
 */
export function entryStatedBy(
  text: string,
  entries: readonly Pick<AccomplishmentLedgerEntry, "id" | "action">[],
): string | undefined {
  const words = new Set(significantWords(text));
  let best: { readonly id: string; readonly share: number } | undefined;
  for (const entry of entries) {
    const wanted = significantWords(entry.action.value);
    if (wanted.length === 0) continue;
    const share = wanted.filter((word) => words.has(word)).length / wanted.length;
    if (share >= carriedWordShare && (best === undefined || share > best.share)) {
      best = { id: entry.id, share };
    }
  }
  return best?.id;
}
