import type { JsonObject } from "@draft-loop/providers";
import {
  type ArtifactSection,
  type AuthorArtifactProposal,
  artifactSectionKinds,
} from "@draft-loop/schemas";
import { z } from "zod";

import type { LineReason } from "./line-check.js";

/*
 * What the writer sends each turn (#4187): lines, each with a section, a type, its text and the
 * passages it was written from. The old proposal repeats a line's text inside its claims, so one
 * sentence is written two or three times; here a line is written once and is its own claim.
 *
 * A CV under way is a list of slots in reading order. A slot keeps its place while its line is
 * refused, so a line that comes back corrected lands where it was meant to be.
 */

export const lineTypes = ["paragraph", "bullet"] as const;
type LineType = (typeof lineTypes)[number];

export interface CvSection {
  readonly id: string;
  readonly title: string;
  readonly kind: ArtifactSection["kind"];
}

export interface CvLine {
  readonly id: string;
  readonly type: LineType;
  readonly text: string;
  /** Ids of the passages the line was written from. */
  readonly sources: readonly string[];
}

/** A line as the writer sends it: `after` is a line, a section for its start, or "" for its end. */
export interface LineEdit extends CvLine {
  readonly section: string;
  readonly after: string;
}

export interface WriterEdits {
  /** The whole ordered list of sections, or empty to leave them as they are. */
  readonly sections: readonly CvSection[];
  readonly lines: readonly LineEdit[];
  readonly remove: readonly string[];
  /** What the writer answers to the review's points, by the short id of each. */
  readonly answers: readonly PointAnswer[];
}

/** One answer to a point: the CV was changed for it, or the reason it was not. */
export interface PointAnswer {
  readonly finding: string;
  readonly done: boolean;
  readonly reason: string;
}

export interface RefusedLine {
  readonly line: CvLine;
  readonly reasons: readonly LineReason[];
}

/** One place in the CV: the line that stands there, the refused one, or both. */
export interface CvSlot {
  readonly id: string;
  readonly section: string;
  readonly line?: CvLine;
  readonly refused?: RefusedLine;
}

export interface CvDraft {
  readonly sections: readonly CvSection[];
  readonly slots: readonly CvSlot[];
}

export const emptyDraft: CvDraft = { sections: [], slots: [] };

const writerEditsSchema = z.strictObject({
  sections: z.array(
    z.strictObject({
      id: z.string().trim().min(1),
      title: z.string().trim().min(1),
      kind: z.enum(artifactSectionKinds),
    }),
  ),
  lines: z.array(
    z.strictObject({
      id: z.string().trim().min(1),
      section: z.string().trim(),
      after: z.string().trim(),
      type: z.enum(lineTypes),
      text: z.string().trim().min(1),
      sources: z.array(z.string()),
    }),
  ),
  remove: z.array(z.string()),
  answers: z.array(
    z.strictObject({ finding: z.string().trim(), done: z.boolean(), reason: z.string().trim() }),
  ),
});

/**
 * The output schema of a writer turn; every field is required, as strict providers ask. Passage
 * ids are left free: the line check answers for an unknown one, and a list of hundreds of allowed
 * ids would be sent with every turn.
 */
export function writerEditsJsonSchema(): JsonObject {
  const { $schema: _meta, ...schema } = z.toJSONSchema(writerEditsSchema, { target: "draft-7" });
  return schema as JsonObject;
}

/** Reads a writer turn; throws a `ZodError` when it does not have the shape asked for. */
export function readWriterEdits(output: unknown): WriterEdits {
  return writerEditsSchema.parse(output);
}

/** The sections the writer asked for; one that still holds lines is never lost by omission. */
export function withSections(draft: CvDraft, asked: readonly CvSection[]): CvDraft {
  if (asked.length === 0) return draft;
  const byId = new Map(asked.map((section) => [section.id, section]));
  const kept = draft.sections.filter(
    ({ id }) => !byId.has(id) && draft.slots.some(({ section }) => section === id),
  );
  return { ...draft, sections: [...byId.values(), ...kept] };
}

export function withoutLines(draft: CvDraft, ids: readonly string[]): CvDraft {
  return { ...draft, slots: draft.slots.filter(({ id }) => !ids.includes(id)) };
}

function placed(slots: readonly CvSlot[], slot: CvSlot, after: string): readonly CvSlot[] {
  if (after === slot.section) return [slot, ...slots];
  const at = after === "" ? -1 : slots.findIndex(({ id }) => id === after);
  return at === -1 ? [...slots, slot] : [...slots.slice(0, at + 1), slot, ...slots.slice(at + 1)];
}

/**
 * The draft with one edit settled: the line stands, or its slot keeps the reasons it cannot. A
 * refused correction leaves the line it was meant to replace where it is.
 */
export function withEdit(
  draft: CvDraft,
  edit: LineEdit,
  reasons: readonly LineReason[] = [],
): CvDraft {
  const { id, type, text, sources, section, after } = edit;
  const line: CvLine = { id, type, text, sources };
  const known = draft.slots.find((slot) => slot.id === id);
  const settled: CvSlot =
    reasons.length === 0
      ? { id, section, line }
      : {
          id,
          section,
          ...(known?.line === undefined ? {} : { line: known.line }),
          refused: { line, reasons },
        };
  // A known line stays in its place unless the edit names another one.
  if (known !== undefined && known.section === section && (after === "" || after === id)) {
    return { ...draft, slots: draft.slots.map((slot) => (slot === known ? settled : slot)) };
  }
  return {
    ...draft,
    slots: placed(
      draft.slots.filter((slot) => slot !== known),
      settled,
      after,
    ),
  };
}

/** The standing lines of a section, in reading order. */
export const linesOf = (draft: CvDraft, sectionId: string): readonly CvLine[] =>
  draft.slots.flatMap(({ section, line }) =>
    section === sectionId && line !== undefined ? [line] : [],
  );

/** The sections that hold a standing line: what the finished CV shows, in order. */
export const shownSections = (draft: CvDraft): readonly CvSection[] =>
  draft.sections.filter(({ id }) => linesOf(draft, id).length > 0);

/** The standing lines as the proposal shape every later step reads: one claim per line. */
export function proposalOfDraft(draft: CvDraft): AuthorArtifactProposal {
  return {
    sections: shownSections(draft).map(({ id, title, kind }) => ({
      title,
      kind,
      blocks: linesOf(draft, id).map(({ type, text, sources }) => ({
        type,
        text,
        claims: [{ text, substantive: true, evidenceChunkIds: [...new Set(sources)] }],
      })),
    })),
  };
}
