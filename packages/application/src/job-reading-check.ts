/*
 * Does a job reading account for the whole posting (#3488)? The posting is split into
 * sentences without a model; each must be classed by the reading exactly once, and every
 * sentence and quote the reading keeps must appear verbatim in its source. Verbatim means the
 * same characters once spacing, bullet markers and typographic quotes are made uniform.
 */
import type { JobReading } from "@draft-loop/schemas";

/** A source the reading may quote: its id and its full text. */
export interface JobReadingSourceText {
  readonly id: string;
  readonly text: string;
  /** Only job postings must be classed sentence by sentence. */
  readonly isJobPosting: boolean;
}

export interface JobReadingCheck {
  /** Posting sentences no reading sentence holds, as the posting states them. */
  readonly unclassed: readonly string[];
  /** Posting sentences the reading gives two different classes. */
  readonly classedTwice: readonly string[];
  /** Reading sentence ids whose text is not in their source. */
  readonly sentencesNotInSource: readonly string[];
  /** Paths of aspect and reason quotes not found in any source they cite. */
  readonly quotesNotInSource: readonly string[];
  readonly ok: boolean;
}

/**
 * A line that is not a list item, ends without `.`, `!` or `?` and has at most this many words
 * is a heading or label, such as "What you'll do", not a sentence to class.
 */
export const jobReadingMaximumLabelWords = 5;

/** Make spacing, dashes and quotes uniform so a verbatim quote matches its source. */
export function uniformText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[‘’ʼ]/gu, "'")
    .replace(/[“”]/gu, '"')
    .replace(/[–—]/gu, "-")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase();
}

/** A line without its leading bullet, heading, quote or `1.` / `1)` list marker. */
function withoutMarker(line: string): string {
  let text = line.trimStart();
  let start = 0;
  while (start < text.length && "-*•#>".includes(text.charAt(start))) start += 1;
  text = text.slice(start).trimStart();
  let digits = 0;
  while (digits < text.length && text.charAt(digits) >= "0" && text.charAt(digits) <= "9") {
    digits += 1;
  }
  const mark = text.charAt(digits);
  if (digits > 0 && (mark === "." || mark === ")") && text.charAt(digits + 1) === " ") {
    text = text.slice(digits + 1);
  }
  return text.trim();
}

function wordCount(text: string): number {
  return text.split(" ").filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/** Split one line after `.`, `!` or `?` followed by a space and an upper-case letter. */
function splitLine(line: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  for (let index = 0; index < line.length - 2; index += 1) {
    const mark = line.charAt(index);
    if (
      (mark === "." || mark === "!" || mark === "?") &&
      line.charAt(index + 1) === " " &&
      /\p{Lu}/u.test(line.charAt(index + 2))
    ) {
      sentences.push(line.slice(start, index + 1).trim());
      start = index + 2;
    }
  }
  sentences.push(line.slice(start).trim());
  return sentences.filter((sentence) => sentence !== "");
}

function isListItem(line: string): boolean {
  const text = line.trimStart();
  return "-*•".includes(text.charAt(0)) || /^\d{1,3}[.)] /u.test(text);
}

function isLabel(line: string): boolean {
  const text = line.trim();
  if (text.startsWith("#")) return true;
  if (isListItem(text) || /[.!?]$/u.test(text)) return false;
  return wordCount(text) <= jobReadingMaximumLabelWords;
}

/** The posting's sentences, in order: one per sentence, headings and labels left out. */
export function postingSentences(text: string): readonly string[] {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "" && !isLabel(line))
    .map(withoutMarker)
    .flatMap(splitLine)
    .filter((sentence) => wordCount(sentence) >= 2);
}

/** Check a reading against the full texts of the sources it reads. */
export function checkJobReading(
  reading: JobReading,
  sources: readonly JobReadingSourceText[],
): JobReadingCheck {
  const uniformById = new Map(sources.map((source) => [source.id, uniformText(source.text)]));
  const inSources = (quote: string, sourceIds: readonly string[]): boolean => {
    const wanted = uniformText(withoutMarker(quote));
    return sourceIds.some((id) => uniformById.get(id)?.includes(wanted) === true);
  };

  const sentencesNotInSource = reading.sentences
    .filter((sentence) => !inSources(sentence.text, [sentence.sourceId]))
    .map(({ id }) => id);

  const quotesNotInSource: string[] = [];
  for (const field of ["mission", "seniority", "scope", "domain"] as const) {
    const aspect = reading[field];
    if (aspect?.basis === "quoted" && !inSources(aspect.excerpt, aspect.sourceIds)) {
      quotesNotInSource.push(field);
    }
  }
  for (const [index, reason] of reading.requirementReasons.entries()) {
    if (!inSources(reason.excerpt, reason.sourceIds)) {
      quotesNotInSource.push(`requirementReasons.${index}`);
    }
  }

  const unclassed: string[] = [];
  const classedTwice: string[] = [];
  for (const source of sources.filter(({ isJobPosting }) => isJobPosting)) {
    const classed = reading.sentences
      .filter(({ sourceId }) => sourceId === source.id)
      .map((sentence) => ({
        text: uniformText(withoutMarker(sentence.text)),
        class: sentence.class,
      }));
    for (const sentence of postingSentences(source.text)) {
      const wanted = uniformText(sentence);
      const classes = new Set(
        classed.filter(({ text }) => text.includes(wanted)).map((entry) => entry.class),
      );
      if (classes.size === 0) unclassed.push(sentence);
      else if (classes.size > 1) classedTwice.push(sentence);
    }
  }

  return {
    unclassed,
    classedTwice,
    sentencesNotInSource,
    quotesNotInSource,
    ok:
      unclassed.length === 0 &&
      classedTwice.length === 0 &&
      sentencesNotInSource.length === 0 &&
      quotesNotInSource.length === 0,
  };
}
