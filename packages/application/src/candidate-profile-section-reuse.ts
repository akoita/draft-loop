/**
 * Section-level reuse for a derivation (#4379): when a Markdown source gets a new version, only
 * its new or changed sections are read by the model, and the facts quoted from its other sections
 * are carried to the new version. Matching is exact text comparison; nothing here judges meaning.
 */

import { createHash } from "node:crypto";

import type {
  CanonicalCandidateProfileFact,
  CanonicalCandidateProfileProvenanceReference,
} from "@draft-loop/schemas";

import type {
  CanonicalCandidateProfileExtractionMaterial,
  CanonicalCandidateProfileExtractionResult,
} from "./candidate-profile-extraction.js";
import { findMarkdownHeadings } from "./canonical-profile-extraction-structure.js";
import { referenceKey } from "./canonical-profile-fact-keys.js";
import { normalizeFormattedEvidenceText } from "./evidence-text-normalization.js";

export const profileSectionReuseSetting = "DRAFT_LOOP_PROFILE_SECTION_REUSE";

/** Whether a changed source is read again by its changed sections only; off by default. */
export function profileSectionReuseEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env[profileSectionReuseSetting]?.trim().toLowerCase() === "on";
}

/** The version of a source that the latest profile was extracted from, unfiltered. */
export interface PreviousSourceText {
  readonly reference: CanonicalCandidateProfileProvenanceReference;
  readonly text: string;
}

interface Range {
  readonly start: number;
  readonly end: number;
}

interface Section extends Range {
  /** Equal for two sections with the same words under the same headings. */
  readonly identity: string;
}

/** One source whose sections are compared; `previous` equals `current` for an unchanged source. */
interface ComparedSource {
  readonly material: CanonicalCandidateProfileExtractionMaterial;
  readonly previousText: string;
  readonly previousSections: readonly Section[];
  readonly currentSections: readonly Section[];
  /** Identities of the sections the model reads (again). */
  readonly read: Set<string>;
}

export interface SectionReusePlan {
  /** What the model still reads; a partly changed source holds its changed sections only. */
  readonly materials: readonly CanonicalCandidateProfileExtractionMaterial[];
  /** Facts that still hold, citing the current source versions. */
  readonly reusedFacts: readonly CanonicalCandidateProfileFact[];
  /** Maps the reference of an earlier version to the current one it was carried to. */
  readonly currentReference: (
    reference: CanonicalCandidateProfileProvenanceReference,
  ) => CanonicalCandidateProfileProvenanceReference | undefined;
  /** Drops the facts a fresh extraction took from heading lines sent only as context. */
  readonly withoutContextFacts: (
    extracted: CanonicalCandidateProfileExtractionResult,
  ) => CanonicalCandidateProfileExtractionResult;
}

export interface PlanSectionReuseInput {
  readonly facts: readonly CanonicalCandidateProfileFact[];
  readonly materials: readonly CanonicalCandidateProfileExtractionMaterial[];
  /** Keys of materials whose version did not change since the latest profile. */
  readonly unchanged: ReadonlySet<string>;
  /** Earlier text of changed materials, by the key of their current reference. */
  readonly previous: ReadonlyMap<string, PreviousSourceText>;
}

/** The text cut at every Markdown heading, or null when it has none. */
function sectionsOf(text: string): readonly Section[] | null {
  const headings = findMarkdownHeadings(text);
  const first = headings[0];
  if (first === undefined) return null;
  const section = (start: number, end: number, path: readonly string[]): Section => ({
    start,
    end,
    // Trailing blank lines move when a neighbour is added or removed; they carry no fact.
    identity: JSON.stringify([path, text.slice(start, end).trimEnd()]),
  });
  const sections = first.offset > 0 ? [section(0, first.offset, [])] : [];
  const stack: { readonly level: number; readonly title: string }[] = [];
  for (const [index, heading] of headings.entries()) {
    while ((stack.at(-1)?.level ?? 0) >= heading.level) stack.pop();
    stack.push(heading);
    sections.push(
      section(
        heading.offset,
        headings[index + 1]?.offset ?? text.length,
        stack.map(({ title }) => title),
      ),
    );
  }
  return sections;
}

function occurrences(text: string, quote: string): readonly Range[] {
  const found: Range[] = [];
  for (let at = text.indexOf(quote); at !== -1; at = text.indexOf(quote, at + 1)) {
    found.push({ start: at, end: at + quote.length });
  }
  return found;
}

function overlaps(left: Range, right: Range): boolean {
  return left.start < right.end && right.start < left.end;
}

/** Sections of the earlier text a fact came from, or undefined when that cannot be told. */
function sectionsCiting(
  source: ComparedSource,
  quote: string | undefined,
  value: string,
): readonly Section[] | undefined {
  if (quote !== undefined) {
    const spans = occurrences(source.previousText, quote);
    if (spans.length === 0) return undefined;
    return source.previousSections.filter((section) =>
      spans.some((span) => overlaps(section, span)),
    );
  }
  const holding = sectionsHolding(source.previousText, source.previousSections, value);
  return holding.length === 0 ? undefined : holding;
}

const normalizedSections = new WeakMap<Section, string>();

function sectionsHolding(
  text: string,
  sections: readonly Section[],
  value: string,
): readonly Section[] {
  const needle = normalizeFormattedEvidenceText(value).text;
  if (needle.length === 0) return [];
  return sections.filter((section) => {
    let words = normalizedSections.get(section);
    if (words === undefined) {
      words = normalizeFormattedEvidenceText(text.slice(section.start, section.end)).text;
      normalizedSections.set(section, words);
    }
    return words.includes(needle);
  });
}

/** Heading lines above a section that name where it belongs. */
function enclosingHeadingLines(text: string, section: Range): readonly Range[] {
  const stack: { readonly level: number; readonly line: Range }[] = [];
  for (const heading of findMarkdownHeadings(text)) {
    if (heading.offset > section.start) break;
    while ((stack.at(-1)?.level ?? 0) >= heading.level) stack.pop();
    const newline = text.indexOf("\n", heading.offset);
    stack.push({
      level: heading.level,
      line: { start: heading.offset, end: newline === -1 ? text.length : newline + 1 },
    });
  }
  return stack.map(({ line }) => line).filter((line) => line.end <= section.start);
}

function mergedRanges(ranges: readonly Range[]): readonly Range[] {
  const merged: Range[] = [];
  for (const range of [...ranges].sort((left, right) => left.start - right.start)) {
    const last = merged.at(-1);
    if (last !== undefined && range.start <= last.end) {
      merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, range.end) };
    } else merged.push(range);
  }
  return merged;
}

function outside(text: string, kept: readonly Range[]): readonly Range[] {
  const gaps: Range[] = [];
  let from = 0;
  for (const range of kept) {
    if (range.start > from) gaps.push({ start: from, end: range.start });
    from = range.end;
  }
  if (from < text.length) gaps.push({ start: from, end: text.length });
  return gaps;
}

/** The material holding only the sections to read, under their headings; undefined when none is. */
function partialMaterial(source: ComparedSource): {
  readonly material: CanonicalCandidateProfileExtractionMaterial | undefined;
  readonly read: readonly Range[];
} {
  const { material } = source;
  const read = source.currentSections.filter((section) => source.read.has(section.identity));
  if (read.length === 0) return { material: undefined, read };
  if (read.length === source.currentSections.length) return { material, read };
  const kept = mergedRanges([
    ...read,
    ...read.flatMap((section) => enclosingHeadingLines(material.text, section)),
  ]);
  const text = kept.map((range) => material.text.slice(range.start, range.end).trim()).join("\n\n");
  if (text.trim().length === 0) return { material: undefined, read };
  return {
    material: {
      ...material,
      // The provider's input is this shorter text, so its checksum identifies it.
      checksum: createHash("sha256").update(text, "utf8").digest("hex"),
      text,
      // Quotes are then resolved in the full text, outside the sections left out.
      sensitivity: {
        originalText: material.text,
        excludedRanges: outside(material.text, kept),
      },
    },
    read,
  };
}

/**
 * Decide which sections the model reads and which facts are carried, or undefined when no changed
 * source can be compared by section.
 *
 * A changed section is read. A fact is carried only when, in every source it cites, its quote sits
 * in sections that did not change. Otherwise it is dropped and every section it was quoted from is
 * read again, which can drop further facts, so the steps repeat until nothing moves. A dropped
 * fact whose words are gone from the text being read is looked for in the other sections, because
 * a merged fact keeps only one quote per source. Whatever cannot be placed is read whole.
 */
export function planSectionReuse(input: PlanSectionReuseInput): SectionReusePlan | undefined {
  const compared = new Map<string, ComparedSource>();
  /** Current key by the key a fact of the latest profile cites. */
  const currentKeyOf = new Map<string, string>();
  let partlyChanged = false;
  for (const material of input.materials) {
    const key = referenceKey(material.reference);
    const previous = input.unchanged.has(key)
      ? { reference: material.reference, text: material.text }
      : input.previous.get(key);
    if (previous === undefined) continue;
    const unchanged = input.unchanged.has(key);
    // A source with withheld sections is compared only as a whole.
    if (material.sensitivity !== undefined && !unchanged) continue;
    const whole = [{ start: 0, end: material.text.length, identity: "whole" }];
    const splittable = material.sensitivity === undefined;
    const currentSections = splittable ? sectionsOf(material.text) : null;
    const previousSections = splittable ? sectionsOf(previous.text) : null;
    if (!unchanged && (currentSections === null || previousSections === null)) continue;
    const before = new Set((previousSections ?? whole).map((section) => section.identity));
    const current = currentSections ?? whole;
    const read = new Set(
      unchanged
        ? []
        : current.map((section) => section.identity).filter((identity) => !before.has(identity)),
    );
    if (!unchanged && read.size === current.length) continue;
    if (!unchanged) partlyChanged = true;
    compared.set(key, {
      material,
      previousText: previous.text,
      previousSections: previousSections ?? whole,
      currentSections: current,
      read,
    });
    currentKeyOf.set(referenceKey(previous.reference), key);
  }
  if (!partlyChanged) return undefined;

  /** Sources read whole after all, because a fact could not be placed in them. */
  const readWhole = (source: ComparedSource): boolean => {
    const before = source.read.size;
    for (const section of source.currentSections) source.read.add(section.identity);
    return source.read.size !== before;
  };
  const isCurrent = (source: ComparedSource, section: Section): boolean =>
    source.currentSections.some((candidate) => candidate.identity === section.identity);

  const sourceFor = (reference: CanonicalCandidateProfileProvenanceReference) => {
    const key = currentKeyOf.get(referenceKey(reference));
    return key === undefined ? undefined : compared.get(key);
  };

  const holds = (fact: CanonicalCandidateProfileFact): boolean =>
    fact.provenance.every((reference) => {
      const source = sourceFor(reference);
      if (source === undefined) return false;
      if (source.read.size === 0 && source.previousText === source.material.text) return true;
      const cited = sectionsCiting(source, reference.quote, fact.value);
      return (
        cited?.every(
          (section) => isCurrent(source, section) && !source.read.has(section.identity),
        ) === true &&
        (reference.quote === undefined || source.material.text.includes(reference.quote))
      );
    });

  const readAgain = (fact: CanonicalCandidateProfileFact): boolean => {
    let moved = false;
    for (const reference of fact.provenance) {
      const source = sourceFor(reference);
      if (source === undefined) continue;
      const cited = sectionsCiting(source, reference.quote, fact.value);
      if (cited === undefined) {
        moved = readWhole(source) || moved;
        continue;
      }
      const before = source.read.size;
      for (const section of cited) {
        if (isCurrent(source, section)) source.read.add(section.identity);
      }
      const { text } = source.material;
      const holding = sectionsHolding(text, source.currentSections, fact.value);
      if (!holding.some((section) => source.read.has(section.identity))) {
        for (const section of holding) source.read.add(section.identity);
      }
      moved = source.read.size !== before || moved;
    }
    return moved;
  };

  let kept = input.facts;
  let moved = true;
  while (moved) {
    moved = false;
    const holding: CanonicalCandidateProfileFact[] = [];
    for (const fact of kept) {
      if (holds(fact)) holding.push(fact);
      else moved = readAgain(fact) || moved;
    }
    // A section read again can only drop more of the facts that still held.
    moved = moved || holding.length !== kept.length;
    kept = holding;
  }

  const currentReference: SectionReusePlan["currentReference"] = (reference) =>
    sourceFor(reference)?.material.reference;
  const reusedFacts = kept.map((fact) => ({
    ...fact,
    provenance: fact.provenance.map((reference) => ({
      ...reference,
      ...(currentReference(reference) ?? {}),
    })),
  }));

  const partial = new Map<string, readonly Range[]>();
  const materials = input.materials.flatMap((material) => {
    const key = referenceKey(material.reference);
    const source = compared.get(key);
    if (source === undefined) return [material];
    const { material: toRead, read } = partialMaterial(source);
    if (toRead === undefined) return [];
    if (toRead !== material) partial.set(key, read);
    return [toRead];
  });

  const fromContextOnly = (fact: CanonicalCandidateProfileFact): boolean =>
    fact.provenance.every((reference) => {
      const read = partial.get(referenceKey(reference));
      const text = compared.get(referenceKey(reference))?.material.text;
      if (read === undefined || text === undefined || reference.quote === undefined) return false;
      return !occurrences(text, reference.quote).some((span) =>
        read.some((range) => overlaps(range, span)),
      );
    });

  return {
    materials,
    reusedFacts,
    currentReference,
    withoutContextFacts: (extracted) => {
      const facts = extracted.facts.filter((fact) => !fromContextOnly(fact));
      if (facts.length === extracted.facts.length) return extracted;
      const ids = new Set(facts.map((fact) => fact.id));
      return {
        facts,
        issues: extracted.issues.filter((issue) => issue.factIds.every((id) => ids.has(id))),
      };
    },
  };
}
