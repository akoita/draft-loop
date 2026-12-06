import { t } from "@lingui/core/macro";

/**
 * How a brief read the whole job posting (#3500), as the brief screen shows it: each sentence's
 * class, the role's mission, seniority, scope and domain, why each requirement has its priority,
 * and expectations the posting implies. The shape mirrors the brief's `jobReading`; this module
 * copies only those fields, so nothing else a brief holds reaches the renderer through it.
 */

export const jobReadingSentenceClasses = [
  "responsibility",
  "must-have",
  "nice-to-have",
  "context",
  "not-a-requirement",
] as const;
export type JobReadingSentenceClass = (typeof jobReadingSentenceClasses)[number];

export interface JobReadingSentenceResult {
  readonly id: string;
  readonly sourceId: string;
  readonly text: string;
  readonly class: JobReadingSentenceClass;
}

export type JobReadingAspectResult =
  | {
      readonly basis: "quoted";
      readonly value: string;
      readonly excerpt: string;
      readonly sourceIds: readonly string[];
    }
  | { readonly basis: "inferred"; readonly value: string; readonly sentenceIds: readonly string[] };

export interface JobReadingRequirementReasonResult {
  readonly requirementId: string;
  readonly excerpt: string;
  readonly sourceIds: readonly string[];
}

export interface JobReadingImpliedExpectationResult {
  readonly id: string;
  readonly text: string;
  readonly sentenceIds: readonly string[];
}

export interface JobReadingResult {
  readonly sentences: readonly JobReadingSentenceResult[];
  readonly mission: JobReadingAspectResult;
  readonly seniority: JobReadingAspectResult | null;
  readonly scope: JobReadingAspectResult | null;
  readonly domain: JobReadingAspectResult | null;
  readonly requirementReasons: readonly JobReadingRequirementReasonResult[];
  readonly impliedExpectations: readonly JobReadingImpliedExpectationResult[];
}

const maximumEntries = 256;
const maximumIdLength = 120;
const maximumTextLength = 2_000;

/**
 * Checks and copies a job reading field by field. `fail` refuses a malformed one: the bridge
 * passes its invalid-input refusal, so a host cannot hand the screen an unchecked reading.
 */
export function normalizeJobReading(value: unknown, fail: () => never): JobReadingResult {
  const record = (candidate: unknown): Record<string, unknown> =>
    typeof candidate === "object" && candidate !== null && !Array.isArray(candidate)
      ? (candidate as Record<string, unknown>)
      : fail();
  const text = (candidate: unknown, maxLength: number): string =>
    typeof candidate === "string" && candidate.trim() !== "" && candidate.length <= maxLength
      ? candidate
      : fail();
  const list = (candidate: unknown, minimum = 0): readonly unknown[] =>
    Array.isArray(candidate) && candidate.length >= minimum && candidate.length <= maximumEntries
      ? candidate
      : fail();
  const ids = (candidate: unknown): readonly string[] =>
    list(candidate, 1).map((id) => text(id, maximumIdLength));
  const aspect = (candidate: unknown): JobReadingAspectResult => {
    const entry = record(candidate);
    if (entry.basis === "quoted") {
      return {
        basis: "quoted",
        value: text(entry.value, maximumTextLength),
        excerpt: text(entry.excerpt, maximumTextLength),
        sourceIds: ids(entry.sourceIds),
      };
    }
    if (entry.basis === "inferred") {
      return {
        basis: "inferred",
        value: text(entry.value, maximumTextLength),
        sentenceIds: ids(entry.sentenceIds),
      };
    }
    return fail();
  };
  const optionalAspect = (candidate: unknown) => (candidate === null ? null : aspect(candidate));
  const reading = record(value);
  return {
    sentences: list(reading.sentences, 1).map((candidate) => {
      const sentence = record(candidate);
      const sentenceClass = sentence.class;
      if (!jobReadingSentenceClasses.includes(sentenceClass as JobReadingSentenceClass)) {
        return fail();
      }
      return {
        id: text(sentence.id, maximumIdLength),
        sourceId: text(sentence.sourceId, maximumIdLength),
        text: text(sentence.text, maximumTextLength),
        class: sentenceClass as JobReadingSentenceClass,
      };
    }),
    mission: aspect(reading.mission),
    seniority: optionalAspect(reading.seniority),
    scope: optionalAspect(reading.scope),
    domain: optionalAspect(reading.domain),
    requirementReasons: list(reading.requirementReasons).map((candidate) => {
      const reason = record(candidate);
      return {
        requirementId: text(reason.requirementId, maximumIdLength),
        excerpt: text(reason.excerpt, maximumTextLength),
        sourceIds: ids(reason.sourceIds),
      };
    }),
    impliedExpectations: list(reading.impliedExpectations).map((candidate) => {
      const expectation = record(candidate);
      return {
        id: text(expectation.id, maximumIdLength),
        text: text(expectation.text, maximumTextLength),
        sentenceIds: ids(expectation.sentenceIds),
      };
    }),
  };
}

export function jobReadingClassLabel(sentenceClass: JobReadingSentenceClass): string {
  switch (sentenceClass) {
    case "responsibility":
      return t`Responsibilities`;
    case "must-have":
      return t`Must-haves`;
    case "nice-to-have":
      return t`Nice-to-haves`;
    case "context":
      return t`Context`;
    case "not-a-requirement":
      return t`Not requirements`;
  }
}

/** One class as a choice for a single sentence. */
export function jobReadingClassOptionLabel(sentenceClass: JobReadingSentenceClass): string {
  switch (sentenceClass) {
    case "responsibility":
      return t`Responsibility`;
    case "must-have":
      return t`Must-have`;
    case "nice-to-have":
      return t`Nice-to-have`;
    case "context":
      return t`Context`;
    case "not-a-requirement":
      return t`Not a requirement`;
  }
}

/** The posting's sentences grouped by class, in class order, leaving out empty classes. */
export function jobReadingSentenceGroups(reading: JobReadingResult): readonly {
  readonly sentenceClass: JobReadingSentenceClass;
  readonly sentences: readonly JobReadingSentenceResult[];
}[] {
  return jobReadingSentenceClasses
    .map((sentenceClass) => ({
      sentenceClass,
      sentences: reading.sentences.filter((sentence) => sentence.class === sentenceClass),
    }))
    .filter((group) => group.sentences.length > 0);
}

/** The labelled aspects the reading has, mission first; missing ones are left out. */
export function jobReadingAspects(reading: JobReadingResult): readonly {
  readonly key: "mission" | "seniority" | "scope" | "domain";
  readonly label: string;
  readonly aspect: JobReadingAspectResult;
}[] {
  const all = [
    { key: "mission", label: t`Mission`, aspect: reading.mission },
    { key: "seniority", label: t`Seniority`, aspect: reading.seniority },
    { key: "scope", label: t`Scope`, aspect: reading.scope },
    { key: "domain", label: t`Domain`, aspect: reading.domain },
  ] as const;
  return all.flatMap((entry) =>
    entry.aspect === null ? [] : [{ key: entry.key, label: entry.label, aspect: entry.aspect }],
  );
}

/** The posting's words that justify a requirement's priority, when the reading kept them. */
export function jobReadingReasonFor(
  reading: JobReadingResult | undefined,
  requirementId: string,
): string | undefined {
  return reading?.requirementReasons.find((reason) => reason.requirementId === requirementId)
    ?.excerpt;
}
