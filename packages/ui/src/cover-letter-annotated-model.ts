import { emptySuperlatives, stockPhrases } from "@draft-loop/application/writing-tells";
import { t } from "@lingui/core/macro";

import type { AnnotatedDraftParagraphView } from "./cover-letter-annotated-contract.js";
import type { CoverLetterKitView } from "./cover-letter-kit-contract.js";
import { letterParagraphs } from "./cover-letter-kit-model.js";

/**
 * The logic of the annotated draft (#3281), apart from rendering. Every note is built without a
 * model: a paragraph's role from where it sits, the requirement it answers from the writing kit,
 * the facts behind it from its citations, and a "say this your way" prompt from a fixed set.
 * Generic phrases are the writing-tells stock phrases and Check my letter's empty superlatives.
 */

/** What a paragraph does in the letter. */
export type AnnotatedParagraphRole = "opening" | "proof" | "employer" | "closing";

export function annotatedParagraphRole(
  paragraph: AnnotatedDraftParagraphView,
  index: number,
  count: number,
): AnnotatedParagraphRole {
  if (index === 0) return "opening";
  if (index === count - 1 && count > 2) return "closing";
  if (paragraph.facts.length === 0 && paragraph.employerFacts.length > 0) return "employer";
  return "proof";
}

/** Words that say nothing about a requirement, in English and French. */
const commonWords = new Set([
  "about",
  "also",
  "been",
  "from",
  "have",
  "into",
  "more",
  "that",
  "their",
  "them",
  "they",
  "this",
  "were",
  "which",
  "will",
  "with",
  "work",
  "your",
  "avec",
  "dans",
  "nous",
  "pour",
  "sont",
  "votre",
  "vous",
]);

function topicWords(text: string): Set<string> {
  const words = text.toLowerCase().match(/\p{L}{4,}/gu) ?? [];
  return new Set(words.filter((word) => !commonWords.has(word)));
}

/** A kit requirement a paragraph answers, numbered from 1 as the kit screen shows it. */
export interface AnsweredRequirement {
  readonly number: number;
  readonly text: string;
}

/**
 * The kit requirement a paragraph answers: the first whose facts the paragraph cites, else the
 * one sharing the most topic words with it (two at least, one for a one-word requirement).
 */
export function answeredRequirement(
  paragraph: AnnotatedDraftParagraphView,
  kit: CoverLetterKitView | undefined,
): AnsweredRequirement | undefined {
  if (kit === undefined) return undefined;
  const cited = new Set(paragraph.facts.map((fact) => fact.factId));
  const byFact = kit.requirements.findIndex((requirement) =>
    requirement.facts.some((fact) => cited.has(fact.factId)),
  );
  if (byFact >= 0) {
    return { number: byFact + 1, text: kit.requirements[byFact]?.text ?? "" };
  }
  const words = topicWords(paragraph.text);
  let best: { index: number; shared: number } | undefined;
  kit.requirements.forEach((requirement, index) => {
    const wanted = topicWords(requirement.text);
    let shared = 0;
    for (const word of wanted) if (words.has(word)) shared += 1;
    if (wanted.size > 0 && shared >= Math.min(2, wanted.size)) {
      if (best === undefined || shared > best.shared) best = { index, shared };
    }
  });
  return best === undefined
    ? undefined
    : { number: best.index + 1, text: kit.requirements[best.index]?.text ?? "" };
}

/** Why the paragraph is there, in one sentence. */
export function annotatedWhy(
  role: AnnotatedParagraphRole,
  requirement: AnsweredRequirement | undefined,
): string {
  if (requirement !== undefined) {
    return t`Answers requirement ${requirement.number}: ${requirement.text}`;
  }
  switch (role) {
    case "opening":
      return t`Opens the letter: names the role and why this employer.`;
    case "employer":
      return t`Shows you know the employer, from a dated fact about them.`;
    case "closing":
      return t`Closes the letter: thanks the reader and asks for the next step.`;
    case "proof":
      return t`Proves what you can do with a fact from your record.`;
  }
}

/** The "say this your way" prompt: a question to answer in the person's own words. */
export function annotatedPrompt(role: AnnotatedParagraphRole): string {
  switch (role) {
    case "opening":
      return t`Why do you want this job? Say it as you would to a friend, in one or two sentences.`;
    case "employer":
      return t`What about this employer made you apply? Name the one thing you would mention in an interview.`;
    case "closing":
      return t`End as you would end an email to someone you respect: one next step, no flourish.`;
    case "proof":
      return t`Tell it as a short story: what you faced, what you did, what changed. Keep the facts, use your words.`;
  }
}

/** A stretch of a paragraph, marked when it is a generic phrase. */
export interface AnnotatedSegment {
  readonly text: string;
  readonly generic: boolean;
}

const genericPhrases: readonly string[] = [...stockPhrases, ...emptySuperlatives];

/**
 * The generic phrases in a text, as [start, end) offsets, in reading order and never overlapping.
 * A phrase counts only as whole words, as the writing-tells check matches it.
 */
export function genericPhraseSpans(
  text: string,
): { readonly start: number; readonly end: number; readonly phrase: string }[] {
  const lower = text.toLowerCase().replaceAll("’", "'");
  // A character whose lower case is longer would shift every offset; such text gets no marks.
  if (lower.length !== text.length) return [];
  const found: { start: number; end: number; phrase: string }[] = [];
  for (const phrase of genericPhrases) {
    let at = lower.indexOf(phrase);
    while (at >= 0) {
      const before = lower[at - 1] ?? "";
      const after = lower[at + phrase.length] ?? "";
      if (!/[\p{L}-]/u.test(before) && !/[\p{L}-]/u.test(after)) {
        found.push({ start: at, end: at + phrase.length, phrase });
      }
      at = lower.indexOf(phrase, at + 1);
    }
  }
  found.sort((left, right) => left.start - right.start || right.end - left.end);
  const spans: typeof found = [];
  for (const span of found) {
    const last = spans.at(-1);
    if (last !== undefined && span.start < last.end) {
      if (span.end > last.end) last.end = span.end;
      continue;
    }
    spans.push({ ...span });
  }
  return spans.map((span) => ({ ...span, phrase: text.slice(span.start, span.end) }));
}

/** The text cut into plain and generic stretches, to underline the generic ones. */
export function annotatedSegments(text: string): AnnotatedSegment[] {
  const segments: AnnotatedSegment[] = [];
  let at = 0;
  for (const span of genericPhraseSpans(text)) {
    if (span.start > at) segments.push({ text: text.slice(at, span.start), generic: false });
    segments.push({ text: text.slice(span.start, span.end), generic: true });
    at = span.end;
  }
  if (at < text.length) segments.push({ text: text.slice(at), generic: false });
  return segments;
}

/** The person's letter: each rewrite box's paragraphs, empty boxes left out. */
export function rewriteParagraphs(rewrites: readonly string[]): string[] {
  return rewrites.flatMap(letterParagraphs);
}

/**
 * The rewrite boxes to start from: one per draft paragraph, filled from the person's saved letter
 * in order. A saved letter longer than the draft keeps its extra paragraphs in the last box.
 */
export function initialRewrites(
  draftParagraphs: number,
  saved: readonly string[] | undefined,
): string[] {
  const own = saved ?? [];
  return Array.from({ length: draftParagraphs }, (_, index) =>
    index === draftParagraphs - 1 ? own.slice(index).join("\n\n") : (own[index] ?? ""),
  );
}

/** The order the person put the drafted paragraphs in: positions in the draft, first to last. */
export type AnnotatedOrder = readonly number[];

/** The draft's own order, 0 to `paragraphs` - 1. */
export function draftOrder(paragraphs: number): number[] {
  return Array.from({ length: paragraphs }, (_, index) => index);
}

/** True when `order` holds each of the draft's paragraph positions exactly once. */
export function isAnnotatedOrder(order: unknown, paragraphs: number): order is AnnotatedOrder {
  if (!Array.isArray(order) || order.length !== paragraphs) return false;
  const seen = new Set<number>();
  for (const entry of order) {
    if (!Number.isInteger(entry) || entry < 0 || entry >= paragraphs || seen.has(entry)) {
      return false;
    }
    seen.add(entry);
  }
  return true;
}

/**
 * Moves the person's paragraph at `position` one place up (-1) or down (+1). Their box moves with
 * its note, so what they wrote stays beside the paragraph it answers. Out of range is a no-op.
 */
export function moveAnnotatedParagraph(
  order: AnnotatedOrder,
  rewrites: readonly string[],
  position: number,
  step: -1 | 1,
): { readonly order: number[]; readonly rewrites: string[] } {
  const target = position + step;
  const nextOrder = [...order];
  const nextRewrites = [...rewrites];
  if (position < 0 || target < 0 || position >= order.length || target >= order.length) {
    return { order: nextOrder, rewrites: nextRewrites };
  }
  [nextOrder[position], nextOrder[target]] = [
    nextOrder[target] as number,
    nextOrder[position] as number,
  ];
  [nextRewrites[position], nextRewrites[target]] = [
    nextRewrites[target] ?? "",
    nextRewrites[position] ?? "",
  ];
  return { order: nextOrder, rewrites: nextRewrites };
}

const annotatedOrderKey = (draftId: string) => `draft-loop.annotated-order.${draftId}`;

/**
 * The order the person chose for this drafted letter on this device, so their saved paragraphs
 * open beside the same notes. A missing, blocked or malformed entry reads as the draft's order.
 */
export function readAnnotatedOrder(
  storage: Pick<Storage, "getItem"> | undefined,
  draftId: string,
  paragraphs: number,
): number[] {
  if (storage === undefined) return draftOrder(paragraphs);
  try {
    const raw: unknown = JSON.parse(storage.getItem(annotatedOrderKey(draftId)) ?? "null");
    return isAnnotatedOrder(raw, paragraphs) ? [...raw] : draftOrder(paragraphs);
  } catch {
    return draftOrder(paragraphs);
  }
}

/** Remembers the chosen order, ignoring quota and security failures. */
export function writeAnnotatedOrder(
  storage: Pick<Storage, "setItem"> | undefined,
  draftId: string,
  order: AnnotatedOrder,
): void {
  if (storage === undefined) return;
  try {
    storage.setItem(annotatedOrderKey(draftId), JSON.stringify(order));
  } catch {
    // A blocked store only means the order is not remembered.
  }
}
