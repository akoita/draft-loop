import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";

/*
 * Which kept selection entries a draft carries (#3571), read without a model. An entry is
 * carried by a block that holds most of the significant words of its action, or by a block that
 * holds a fair share of them and cites evidence whose excerpt contains the entry's quoted action
 * excerpt, or is contained in it. A cited chunk alone is not enough: several accomplishments can
 * share one chunk, and a block that uses one of them does not carry the others. Header and skills-like sections never count, so a keyword list does not
 * stand in for an accomplishment. Counts only: nothing is recorded.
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
    readonly blocks: readonly { readonly id: string; readonly text: string }[];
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
function significantWords(text: string): string[] {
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

/** The ids of the given entries the draft carries. */
export function entriesCarriedByDraft(
  entries: readonly Pick<AccomplishmentLedgerEntry, "id" | "action">[],
  draft: DraftShape,
): ReadonlySet<string> {
  const excerptsByBlock = new Map<string, string[]>();
  for (const claim of draft.claims) {
    const list = excerptsByBlock.get(claim.blockId) ?? [];
    list.push(...claim.evidence.map(({ excerpt }) => normalized(excerpt)));
    excerptsByBlock.set(claim.blockId, list);
  }
  const blocks = draft.sections
    .filter((section) => !ignoredSectionKinds.has(section.kind))
    .flatMap((section) => section.blocks)
    .map((block) => ({
      words: new Set(significantWords(block.text)),
      excerpts: excerptsByBlock.get(block.id) ?? [],
    }));
  const carried = new Set<string>();
  for (const entry of entries) {
    const { action } = entry;
    const wanted = significantWords(action.value);
    if (wanted.length === 0) continue;
    const excerpt = action.basis === "quoted" ? normalized(action.excerpt) : undefined;
    const held = (words: ReadonlySet<string>) =>
      wanted.filter((word) => words.has(word)).length / wanted.length;
    const isCarried = blocks.some(({ words, excerpts }) => {
      const share = held(words);
      if (share >= carriedWordShare) return true;
      return (
        excerpt !== undefined &&
        share >= citedWordShare &&
        excerpts.some((cited) => excerptMatches(excerpt, cited))
      );
    });
    if (isCarried) carried.add(entry.id);
  }
  return carried;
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
