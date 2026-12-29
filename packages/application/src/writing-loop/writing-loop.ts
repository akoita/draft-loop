import { createLineCheck, type EvidencePassage, type LineReason } from "./line-check.js";
import {
  type CvDraft,
  type CvLine,
  emptyDraft,
  type LineEdit,
  type RefusedLine,
  type WriterEdits,
  withEdit,
  withoutLines,
  withSections,
} from "./line-format.js";

/*
 * One writer, turn after turn (#4188). It sends edits; code checks each line's facts, a reader
 * compares its meaning with its passages, and a refused line comes back with the reason. Code
 * accepts or refuses a line and never writes one: the finished CV holds the writer's words only,
 * and a line still refused at the end is reported to the person.
 */

/** Write, correct, read once more. More turns rewrote good lines and cost most of a run's time. */
export const maximumWritingTurns = 3;

/** Answer the review, then correct what was refused or dropped. */
export const maximumRevisionTurns = 2;

/** What the writer sees before each turn. */
export interface WriterTurn {
  readonly turn: number;
  readonly turnsLeft: number;
  readonly draft: CvDraft;
  /** What is wrong with the CV as a whole. */
  readonly notes: readonly string[];
}

export interface LineToRead {
  readonly line: CvLine;
  readonly passages: readonly EvidencePassage[];
  /** What code could not settle about the line. */
  readonly questions: readonly LineReason[];
}

export interface WritingLoopPorts {
  /** The writer's next edits; none when it would sign the CV as it stands. */
  readonly write: (turn: WriterTurn) => Promise<WriterEdits>;
  /**
   * The reasons each line cannot stand, by line id, empty for a line that stands. A line the
   * answer leaves out was not read.
   */
  readonly read: (
    lines: readonly LineToRead[],
  ) => Promise<ReadonlyMap<string, readonly LineReason[]>>;
  /** What is wrong with the CV as a whole, in words the writer can act on. */
  readonly review: (draft: CvDraft) => readonly string[];
  /** Whether a failed turn ends the loop with the CV written so far, or fails the step. */
  readonly keepAfter: (error: unknown) => boolean;
}

export interface WritingLoopResult {
  readonly draft: CvDraft;
  readonly refused: readonly RefusedLine[];
  /** Lines that stand although no reader compared them with their passages. */
  readonly unread: readonly CvLine[];
  readonly turns: number;
  readonly stopped: "writer-done" | "settled" | "turn-limit" | "interrupted";
}

const refusedLines = (draft: CvDraft): readonly RefusedLine[] =>
  draft.slots.flatMap(({ refused }) => (refused === undefined ? [] : [refused]));

const hasLine = ({ slots }: CvDraft): boolean => slots.some(({ line }) => line !== undefined);

const isEmpty = ({ sections, lines, remove }: WriterEdits): boolean =>
  sections.length === 0 && lines.length === 0 && remove.length === 0;

/** The cited passages and the headings they stand under, each once. */
function withHeadings(
  sources: readonly string[],
  passages: ReadonlyMap<string, EvidencePassage>,
): readonly EvidencePassage[] {
  const cited = sources.flatMap((source) => passages.get(source) ?? []);
  const ids = new Set(cited.flatMap(({ id, under = [] }) => [...under, id]));
  return [...ids].flatMap((id) => passages.get(id) ?? []);
}

export async function runWritingLoop(
  input: WritingLoopPorts & {
    readonly evidence: readonly EvidencePassage[];
    readonly maxTurns?: number;
    /** The CV a revision starts from; its lines were checked when they were written. */
    readonly draft?: CvDraft;
    /** Add the citation a line most likely forgot, for the reader to judge; off by default. */
    readonly citeFound?: boolean;
  },
): Promise<WritingLoopResult> {
  const check = createLineCheck(input.evidence);
  const passages = new Map(input.evidence.map((passage) => [passage.id, passage]));
  /** Checks a line, with the passages it most likely forgot to cite when the run adds them. */
  const checkSources = (written: LineEdit) => {
    const first = check(written);
    if (input.citeFound !== true || first.found.length === 0) return { sent: written, ...first };
    const sent = { ...written, sources: [...written.sources, ...first.found] };
    const again = check(sent);
    const added: LineReason = {
      kind: "meaning",
      value: written.text,
      message: `A program added ${first.found.join(", ")} to the sources because it states a part of the line: decide whether it speaks of the same thing.`,
    };
    return { sent, ...again, questions: [...again.questions, added] };
  };
  const maxTurns = input.maxTurns ?? maximumWritingTurns;
  let draft = input.draft ?? emptyDraft;
  let notes = input.draft === undefined ? [] : input.review(draft);
  const unread = new Map<string, LineToRead>();

  const result = (stopped: WritingLoopResult["stopped"], turns: number): WritingLoopResult => ({
    draft,
    refused: refusedLines(draft),
    unread: [...unread.values()].map(({ line }) => line),
    turns,
    stopped,
  });

  for (let turn = 1; turn <= maxTurns; turn += 1) {
    const nothingOpen = turn > 1 && notes.length === 0 && refusedLines(draft).length === 0;
    let edits: WriterEdits;
    try {
      edits = await input.write({ turn, turnsLeft: maxTurns - turn, draft, notes });
    } catch (error) {
      if (!hasLine(draft) || turn === 1 || !input.keepAfter(error)) throw error;
      return result("interrupted", turn - 1);
    }
    if (isEmpty(edits)) return result("writer-done", turn);

    draft = withoutLines(withSections(draft, edits.sections), edits.remove);
    for (const id of edits.remove) unread.delete(id);
    const sections = new Set(draft.sections.map(({ id }) => id));
    // The last edit of a line wins when one turn sends it twice.
    const lines = [...new Map(edits.lines.map((edit) => [edit.id, edit])).values()];
    const checked = lines.map((written) => {
      const { sent, refused, questions, headings } = checkSources(written);
      // A line cites the heading its employer or dates come from, whether or not the writer did.
      const edit =
        headings.length === 0 ? sent : { ...sent, sources: [...sent.sources, ...headings] };
      const place: readonly LineReason[] = sections.has(edit.section)
        ? []
        : [
            {
              kind: "place",
              value: edit.section,
              message: `"${edit.section}" is not a section of the CV: name one, or add it.`,
            },
          ];
      return { edit, refused: [...place, ...refused], questions };
    });

    const toRead = new Map(unread);
    for (const { edit, refused, questions } of checked) {
      toRead.delete(edit.id);
      if (refused.length > 0) continue;
      const { id, type, text, sources } = edit;
      toRead.set(id, {
        line: { id, type, text, sources },
        passages: withHeadings(sources, passages),
        questions,
      });
    }
    let answers: ReadonlyMap<string, readonly LineReason[]> = new Map();
    if (toRead.size > 0) {
      try {
        answers = await input.read([...toRead.values()]);
      } catch (error) {
        // The lines stand unread; the next turn asks again, and the end says so.
        if (!input.keepAfter(error)) throw error;
      }
    }

    for (const { edit, refused } of checked) {
      draft = withEdit(draft, edit, [...refused, ...(answers.get(edit.id) ?? [])]);
    }
    // A line that stood unread and is now found false leaves the CV like any refused one.
    for (const [id, { line }] of unread) {
      const reasons = answers.get(id) ?? [];
      if (reasons.length === 0 || lines.some((edit) => edit.id === id)) continue;
      draft = {
        ...draft,
        slots: draft.slots.map((slot) =>
          slot.id === id ? { id, section: slot.section, refused: { line, reasons } } : slot,
        ),
      };
    }
    unread.clear();
    for (const [id, entry] of toRead) if (!answers.has(id)) unread.set(id, entry);

    notes = input.review(draft);
    // The writer has read a CV with nothing open once; what it changed then stands too.
    if (nothingOpen && notes.length === 0 && refusedLines(draft).length === 0) {
      return result("settled", turn);
    }
  }
  return result("turn-limit", maxTurns);
}
