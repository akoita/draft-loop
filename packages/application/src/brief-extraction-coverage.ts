/*
 * Does an extracted brief account for every responsibility a job posting lists (#3387)? Each
 * listed line is matched on its own, so a brief with the right number of entries but the wrong
 * ones does not pass. Matching is by shared content words, which is a proxy for meaning: the
 * check finds dropped and invented lines, and a person still reads a paraphrase.
 */

/** One responsibility as the posting states it, without its bullet marker. */
export interface ListedResponsibility {
  readonly id: string;
  readonly line: string;
}

/** A brief entry the check reads: a responsibility or a requirement, with its verified quote. */
export interface BriefCoverageEntry {
  readonly kind: "responsibility" | "requirement";
  readonly text: string;
  readonly excerpt?: string;
}

export interface AccountedResponsibility {
  readonly responsibilityId: string;
  readonly entryKind: BriefCoverageEntry["kind"];
  readonly entryText: string;
  /** `text`: the entry says it. `quote`: only the entry's source quote does; read the entry. */
  readonly by: "text" | "quote";
}

export interface ResponsibilityCoverage {
  readonly accounted: readonly AccountedResponsibility[];
  /** Ids of listed responsibilities no entry states or quotes. */
  readonly unaccounted: readonly string[];
  /** Responsibility entries whose words the posting does not hold. */
  readonly unsupported: readonly string[];
  readonly ok: boolean;
}

/** The share of a listed line's content words an entry must hold to account for it. */
export const responsibilityCoverageThreshold = 0.6;
/** The share of an entry's own content words the posting must hold for it to be supported. */
export const responsibilitySupportThreshold = 0.5;

const stopWords = new Set(
  "a an and are as at be by for from in into is it its of on or our that the their them they this to we what when where which who will with you your".split(
    " ",
  ),
);

function stem(word: string): string {
  for (const suffix of ["ing", "ed", "es", "s"]) {
    if (word.endsWith(suffix) && word.length - suffix.length >= 4) {
      return word.slice(0, word.length - suffix.length);
    }
  }
  return word;
}

/** A text's content words: lower case, without stop words, crudely stemmed. */
export function contentWords(text: string): ReadonlySet<string> {
  const words =
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.filter((word) => word.length > 2 && !stopWords.has(word)).map(stem));
}

function shareHeld(words: ReadonlySet<string>, holder: ReadonlySet<string>): number {
  if (words.size === 0) return 0;
  let held = 0;
  for (const word of words) if (holder.has(word)) held += 1;
  return held / words.size;
}

function accountFor(
  responsibility: ListedResponsibility,
  entries: readonly BriefCoverageEntry[],
): AccountedResponsibility | undefined {
  const lineWords = contentWords(responsibility.line);
  let quoted: BriefCoverageEntry | undefined;
  for (const entry of entries) {
    if (shareHeld(lineWords, contentWords(entry.text)) >= responsibilityCoverageThreshold) {
      return {
        responsibilityId: responsibility.id,
        entryKind: entry.kind,
        entryText: entry.text,
        by: "text",
      };
    }
    if (
      quoted === undefined &&
      entry.excerpt !== undefined &&
      shareHeld(lineWords, contentWords(entry.excerpt)) >= responsibilityCoverageThreshold
    ) {
      quoted = entry;
    }
  }
  return quoted === undefined
    ? undefined
    : {
        responsibilityId: responsibility.id,
        entryKind: quoted.kind,
        entryText: quoted.text,
        by: "quote",
      };
}

/** Match every listed responsibility to a brief entry, and every responsibility entry to the posting. */
export function responsibilityCoverage(
  postingText: string,
  listed: readonly ListedResponsibility[],
  entries: readonly BriefCoverageEntry[],
): ResponsibilityCoverage {
  const accounted: AccountedResponsibility[] = [];
  const unaccounted: string[] = [];
  for (const responsibility of listed) {
    const match = accountFor(responsibility, entries);
    if (match === undefined) unaccounted.push(responsibility.id);
    else accounted.push(match);
  }
  const postingWords = contentWords(postingText);
  const unsupported = entries
    .filter(
      (entry) =>
        entry.kind === "responsibility" &&
        shareHeld(contentWords(entry.text), postingWords) < responsibilitySupportThreshold,
    )
    .map((entry) => entry.text);
  return {
    accounted,
    unaccounted,
    unsupported,
    ok: unaccounted.length === 0 && unsupported.length === 0,
  };
}
