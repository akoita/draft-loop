import { createHash } from "node:crypto";

import {
  type JobReading,
  type JobReadingAspect,
  type JobReadingImpliedExpectation,
  type JobReadingRequirementReason,
  type JobReadingSentence,
  jobReadingSchema,
  type OpportunityBriefIssue,
} from "@draft-loop/schemas";
import type { OpportunityExtractionJobReading } from "@draft-loop/schemas/opportunity-extraction";

import { checkJobReading, postingSentences } from "./job-reading-check.js";
import { verifiedOpportunityExcerpt } from "./opportunity-excerpt.js";

/*
 * The job reading of an extracted brief (#3489). The application splits each job posting into
 * numbered sentences and sends them; the model classes each number. Here the answer becomes a
 * brief's reading: sentences keep the posting's own words, quotes are verified, inferences
 * cite sentences, and a reading that leaves a sentence unclassed is dropped with a warning the
 * candidate sees. The rest of the brief never depends on the reading.
 */

/** A posting sentence as the model receives it. */
export interface NumberedSentence {
  readonly number: number;
  readonly sourceId: string;
  readonly text: string;
}

interface ReadingSource {
  readonly id: string;
  readonly classification: string;
  readonly text: string;
}

/** Number the sentences of every job posting among the sources, from 1. */
export function numberedPostingSentences(
  sources: readonly ReadingSource[],
): readonly NumberedSentence[] {
  const numbered: NumberedSentence[] = [];
  for (const source of sources) {
    if (source.classification !== "job-posting") continue;
    for (const text of postingSentences(source.text)) {
      numbered.push({ number: numbered.length + 1, sourceId: source.id, text });
    }
  }
  return numbered;
}

export interface MappedJobReading {
  readonly jobReading?: JobReading;
  readonly issues: readonly OpportunityBriefIssue[];
}

/** A reason shorter than this is a heading or label, not the posting's words on importance. */
const minimumReasonWords = 4;

type ProposedAspect = NonNullable<OpportunityExtractionJobReading>["mission"];

function sentenceIds(numbers: readonly number[], ids: ReadonlyMap<number, string>): string[] {
  return [...new Set(numbers.flatMap((number) => ids.get(number) ?? []))];
}

function mapAspect(
  aspect: ProposedAspect,
  sourceText: ReadonlyMap<string, string>,
  ids: ReadonlyMap<number, string>,
): JobReadingAspect | null {
  if (aspect.basis === "none" || aspect.value.trim() === "") return null;
  const excerpt =
    aspect.basis === "quoted"
      ? verifiedOpportunityExcerpt(aspect.excerpt, aspect.sourceIds, sourceText)
      : undefined;
  if (excerpt !== undefined) {
    return {
      basis: "quoted",
      value: aspect.value.trim(),
      excerpt,
      sourceIds: [...new Set(aspect.sourceIds)],
    };
  }
  // A quote that is not in the source falls back to the sentences the model read it from.
  const cited = sentenceIds(aspect.sentenceNumbers, ids);
  return cited.length === 0
    ? null
    : { basis: "inferred", value: aspect.value.trim(), sentenceIds: cited };
}

function droppedReading(
  operationId: string,
  postingIds: readonly string[],
  message: string,
): MappedJobReading {
  const id = `extraction-issue-${createHash("sha256")
    .update(["job-reading", operationId, ...postingIds].join("\u0000"), "utf8")
    .digest("hex")
    .slice(0, 32)}`;
  return {
    issues: [
      {
        id,
        code: "extraction-failure",
        // Acknowledged: the brief still works without a reading, so it never blocks review.
        status: "acknowledged",
        severity: "warning",
        message,
        sourceIds: postingIds.length === 0 ? ["extraction-source"] : [...postingIds],
      },
    ],
  };
}

/**
 * Turn the model's reading into the brief's. `requirementIds[n - 1]` is the brief id of the
 * model's requirement number `n`; a reason for a requirement the brief dropped is left out.
 */
export function mapJobReading(input: {
  readonly reading: OpportunityExtractionJobReading;
  readonly sentences: readonly NumberedSentence[];
  readonly requirementIds: readonly string[];
  readonly sources: readonly ReadingSource[];
  readonly operationId: string;
}): MappedJobReading {
  const { reading, sentences, sources } = input;
  if (reading === null || sentences.length === 0) return { issues: [] };
  const postingIds = sources
    .filter(({ classification }) => classification === "job-posting")
    .map(({ id }) => id);
  const sourceText = new Map(sources.map((source) => [source.id, source.text]));

  const classesByNumber = new Map<number, Set<JobReadingSentence["class"]>>();
  for (const { number, class: sentenceClass } of reading.sentenceClasses) {
    const classes = classesByNumber.get(number) ?? new Set();
    classes.add(sentenceClass);
    classesByNumber.set(number, classes);
  }
  const classed: JobReadingSentence[] = [];
  const ids = new Map<number, string>();
  for (const sentence of sentences) {
    const classes = [...(classesByNumber.get(sentence.number) ?? [])];
    const only = classes.length === 1 ? classes[0] : undefined;
    if (only === undefined) continue;
    const id = `reading-sentence-${sentence.number}`;
    ids.set(sentence.number, id);
    classed.push({ id, sourceId: sentence.sourceId, text: sentence.text, class: only });
  }

  const mission = mapAspect(reading.mission, sourceText, ids);
  if (mission === null) {
    return droppedReading(
      input.operationId,
      postingIds,
      "The job reading was left out: its mission had neither a quote from the posting nor a sentence it came from.",
    );
  }

  const reasons: JobReadingRequirementReason[] = [];
  const reasoned = new Set<string>();
  for (const reason of reading.requirementReasons) {
    const requirementId = input.requirementIds[reason.requirementNumber - 1];
    const excerpt = verifiedOpportunityExcerpt(reason.excerpt, reason.sourceIds, sourceText);
    // A heading such as "What you'll bring" says where a requirement sits, not why it matters.
    const words = excerpt?.split(" ").length ?? 0;
    if (
      requirementId === undefined ||
      excerpt === undefined ||
      words < minimumReasonWords ||
      reasoned.has(requirementId)
    ) {
      continue;
    }
    reasoned.add(requirementId);
    reasons.push({ requirementId, excerpt, sourceIds: [...new Set(reason.sourceIds)] });
  }

  const expectations: JobReadingImpliedExpectation[] = [];
  for (const [index, expectation] of reading.impliedExpectations.entries()) {
    const cited = sentenceIds(expectation.sentenceNumbers, ids);
    if (cited.length > 0 && expectation.text.trim() !== "") {
      expectations.push({
        id: `reading-expectation-${index + 1}`,
        text: expectation.text,
        sentenceIds: cited,
      });
    }
  }

  const candidate = {
    sentences: classed,
    mission,
    seniority: mapAspect(reading.seniority, sourceText, ids),
    scope: mapAspect(reading.scope, sourceText, ids),
    domain: mapAspect(reading.domain, sourceText, ids),
    requirementReasons: reasons,
    impliedExpectations: expectations,
  };
  const parsed = jobReadingSchema.safeParse(candidate);
  const check = parsed.success
    ? checkJobReading(
        parsed.data,
        sources.map((source) => ({
          id: source.id,
          text: source.text,
          isJobPosting: source.classification === "job-posting",
        })),
      )
    : undefined;
  if (!parsed.success || check === undefined || !check.ok) {
    const missing = sentences.length - classed.length;
    return droppedReading(
      input.operationId,
      postingIds,
      `The job reading was left out: ${missing} of ${sentences.length} posting sentences had no single class.`,
    );
  }
  return { jobReading: parsed.data, issues: [] };
}
