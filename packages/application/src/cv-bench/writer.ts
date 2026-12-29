import {
  type BenchAccomplishment,
  type BenchCase,
  type BenchSubject,
  benchSubjects,
} from "./case.js";
import { records, sentPassages } from "./json-input.js";
import type { BenchCall, BenchRecord } from "./model-calls.js";

/*
 * The scripted writer. It is honest and exact unless a scenario says otherwise: it states the
 * selected accomplishments in the candidate's own words and cites the passage that holds them.
 * A scenario describes one way a real writer has failed, as a change to that behaviour.
 */

export interface WriterBehaviour {
  /** Roles and projects left out of the draft, by the case's ids. */
  readonly omitSubjects?: readonly string[];
  /** Accomplishments left out of the draft, by the case's ids. */
  readonly omitAccomplishments?: readonly string[];
  /** Sections left out of the draft, by title. */
  readonly omitSections?: readonly string[];
  /** The Summary's only sentence, cited to a passage that does not support it. */
  readonly unsupportedSummary?: string;
  /** Rewordings of single accomplishments, keyed by the case's ids. */
  readonly rewordings?: Readonly<Record<string, string>>;
}

export interface BenchDraftSection {
  readonly title: string;
  readonly kind: string;
  readonly blocks: readonly BenchRecord[];
}

/** The run's id for the passage that states `text`, preferring one that holds little else. */
function citing(call: BenchCall, text: string): string[] {
  const holding = sentPassages(call.input.retrievedEvidence)
    .filter((chunk) => String(chunk.text).includes(text))
    .sort((left, right) => String(left.text).length - String(right.text).length);
  return holding.slice(0, 1).map(({ id }) => String(id));
}

const claim = (text: string, evidenceChunkIds: readonly string[]) => ({
  text,
  substantive: true,
  evidenceChunkIds,
});

/** One line stating `text`, cited to the passage that holds `source`. */
function line(call: BenchCall, type: string, text: string, sources: readonly string[] = [text]) {
  return {
    type,
    text,
    claims: [claim(text, [...new Set(sources.flatMap((source) => citing(call, source)))])],
  };
}

/** A role or project line, each part cited to the passage that states it. */
function heading(call: BenchCall, subject: BenchSubject) {
  return {
    type: "paragraph",
    text: subject.heading,
    claims: subject.placing.map((part) => claim(part, citing(call, part))),
  };
}

/** The accomplishments the pipeline selected for this job, or all when it selected none. */
function selected(value: BenchCase, call: BenchCall): readonly BenchAccomplishment[] {
  const all = benchSubjects(value).flatMap((subject) => subject.accomplishments);
  const { cvSelection } = call.input;
  if (cvSelection === undefined) return all;
  const kept = JSON.stringify(cvSelection);
  return all.filter(({ text }) => kept.includes(text));
}

export function accomplishmentBlock(
  item: BenchAccomplishment,
  call: BenchCall,
  behaviour: WriterBehaviour = {},
) {
  return line(call, "bullet", behaviour.rewordings?.[item.id] ?? item.text, [item.text]);
}

/** A whole draft, as the first round and a full rewrite answer it. */
export function writeDraft(
  value: BenchCase,
  call: BenchCall,
  behaviour: WriterBehaviour = {},
): { readonly sections: readonly BenchDraftSection[] } {
  const kept = selected(value, call).filter(
    ({ id }) => behaviour.omitAccomplishments?.includes(id) !== true,
  );
  const subjects = benchSubjects(value)
    .filter(({ id }) => behaviour.omitSubjects?.includes(id) !== true)
    .map((subject) => ({
      ...subject,
      accomplishments: subject.accomplishments.filter((item) => kept.includes(item)),
    }));
  const blocksOf = (kind: "role" | "project") =>
    subjects
      .filter((subject) => subject.kind === kind)
      .filter(({ accomplishments }) => kind === "role" || accomplishments.length > 0)
      .flatMap((subject) => [
        heading(call, subject),
        ...subject.accomplishments.map((item) => accomplishmentBlock(item, call, behaviour)),
      ]);
  const summary =
    behaviour.unsupportedSummary === undefined
      ? line(call, "paragraph", value.summary)
      : line(call, "paragraph", behaviour.unsupportedSummary, [value.education[0] ?? ""]);
  const bullets = (entries: readonly string[]) => entries.map((text) => line(call, "bullet", text));
  const sections: BenchDraftSection[] = [
    { title: "Summary", kind: "summary", blocks: [summary] },
    { title: "Experience", kind: "experience", blocks: blocksOf("role") },
    { title: "Projects", kind: "projects", blocks: blocksOf("project") },
    { title: "Education", kind: "education", blocks: bullets(value.education) },
    { title: "Certifications", kind: "certifications", blocks: bullets(value.certifications) },
    { title: "Languages", kind: "languages", blocks: bullets(value.languages) },
    {
      title: "Skills",
      kind: "skills",
      blocks: [line(call, "bullet", value.skills.join(", "), value.skills)],
    },
  ];
  return {
    sections: sections.filter(
      ({ title, blocks }) => blocks.length > 0 && behaviour.omitSections?.includes(title) !== true,
    ),
  };
}

/**
 * The same draft as the writing loop's writer sends it (#4188): one edit per block, then nothing.
 * It leaves out a line it was refused, as a writer with no better evidence would.
 */
export function writeEdits(value: BenchCase, call: BenchCall, behaviour: WriterBehaviour = {}) {
  if (call.input.turn !== 1 || records(call.input.lines).length > 0) {
    return {
      sections: [],
      lines: [],
      remove: records(call.input.refused).map(({ id }) => id),
      answers: [],
    };
  }
  const { sections } = writeDraft(value, call, behaviour);
  return {
    sections: sections.map(({ title, kind }) => ({ id: title, title, kind })),
    lines: sections.flatMap(({ title, blocks }) =>
      blocks.map((block, index) => ({
        id: `${title}-${index + 1}`,
        section: title,
        after: "",
        type: block.type,
        text: block.text,
        sources: [
          ...new Set(records(block.claims).flatMap(({ evidenceChunkIds }) => evidenceChunkIds)),
        ],
      })),
    ),
    remove: [],
    answers: [],
  };
}
