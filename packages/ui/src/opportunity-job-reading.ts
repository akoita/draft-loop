import type { ApiSchemas } from "@draft-loop/client-core/api-client";
import { t } from "@lingui/core/macro";

/**
 * How a brief read the whole job posting (#3500), as the brief screen shows it: each sentence's
 * class, the role's mission, seniority, scope and domain, why each requirement has its priority,
 * and expectations the posting implies.
 */
export type JobReadingResult = NonNullable<ApiSchemas["Opportunity"]["brief"]["jobReading"]>;
export type JobReadingSentenceResult = JobReadingResult["sentences"][number];
export type JobReadingSentenceClass = JobReadingSentenceResult["class"];
export type JobReadingAspectResult = JobReadingResult["mission"];

/** The classes in the order the screen groups them. */
export const jobReadingSentenceClasses = [
  "responsibility",
  "must-have",
  "nice-to-have",
  "context",
  "not-a-requirement",
] as const satisfies readonly JobReadingSentenceClass[];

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
