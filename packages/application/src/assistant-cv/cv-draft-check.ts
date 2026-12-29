import type { AssistantCv, AssistantCvCheck } from "@draft-loop/schemas/assistant-cv";

import { draftEvidence } from "../writing-loop/draft-artifact.js";
import { wholeCvNotes } from "../writing-loop/draft-notes.js";
import { createLineCheck, type LineReason } from "../writing-loop/line-check.js";
import {
  emptyDraft,
  shownSections,
  type WriterEdits,
  withEdit,
  withSections,
} from "../writing-loop/line-format.js";
import type { CvWritingMaterial } from "./cv-material.js";
import { materialAliases } from "./cv-material-pages.js";

/*
 * Checks a CV the candidate's assistant wrote (#4385), by code alone: the figures, dates and
 * addresses of each line against the evidence, then the CV as a whole. No model reads it here.
 */

/** The assistant's CV as the writing loop's edits, its lines numbered in reading order. */
export function assistantCvEdits({ sections }: AssistantCv): WriterEdits {
  let count = 0;
  return {
    sections: sections.map(({ title, kind }, index) => ({ id: `S${index + 1}`, title, kind })),
    lines: sections.flatMap(({ lines }, index) =>
      lines.map(({ type, text, sources }) => {
        count += 1;
        return { id: `L${count}`, section: `S${index + 1}`, after: "", type, text, sources };
      }),
    ),
    remove: [],
    answers: [],
  };
}

const messages = (reasons: readonly LineReason[]) => reasons.map(({ message }) => message);

export function checkAssistantCv(material: CvWritingMaterial, cv: AssistantCv): AssistantCvCheck {
  const { context, evidence, id } = material;
  const { aliasOf } = materialAliases(material);
  const passages = draftEvidence({
    executionId: id,
    context,
    retrievedEvidence: evidence,
    aliasOf,
    currentArtifact: null,
  });
  const check = createLineCheck(passages.passages);
  const { sections, lines } = assistantCvEdits(cv);
  const checked = lines.map((line) => ({ line, ...check(line) }));
  const draft = checked.reduce(
    (current, { line, refused }) => withEdit(current, line, refused),
    withSections(emptyDraft, sections),
  );
  const told = (pick: (entry: (typeof checked)[number]) => readonly LineReason[]) =>
    checked.flatMap((entry) => {
      const reasons = messages(pick(entry));
      return reasons.length === 0 ? [] : [{ line: entry.line.id, text: entry.line.text, reasons }];
    });
  const refused = told((entry) => entry.refused);
  return {
    material_id: id,
    accepted: refused.length === 0,
    refused,
    questions: told((entry) => (entry.refused.length === 0 ? entry.questions : [])),
    notes:
      shownSections(draft).length === 0 ? [] : wholeCvNotes({ evidence: passages, draft, context }),
  };
}

/** The CV as a run keeps it: each source by the run's own passage id, whatever its order. */
export function withRunPassageIds(material: CvWritingMaterial, cv: AssistantCv): AssistantCv {
  const { idOf } = materialAliases(material);
  return {
    sections: cv.sections.map((section) => ({
      ...section,
      lines: section.lines.map((line) => ({
        ...line,
        sources: line.sources.map((id) => idOf.get(id) ?? id),
      })),
    })),
  };
}
