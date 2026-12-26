import { createLineCheck, type EvidencePassage, type LineReason } from "./line-check.js";

/*
 * Prototype for the writing-loop comparison; no run uses it.
 *
 * One author. The writer sends line edits; each is checked, and a refused one comes back with its
 * reason and does not land. Code accepts or refuses a line and never writes one: the finished CV
 * holds the writer's words only, and a line still refused at the end is handed to the person.
 */

export interface CvLine {
  readonly id: string;
  readonly text: string;
  readonly sources: readonly string[];
}

export type LineEdit =
  | ({ readonly op: "write"; readonly after?: string } & CvLine)
  | { readonly op: "remove"; readonly id: string };

export interface RefusedLine {
  readonly line: CvLine;
  readonly reasons: readonly LineReason[];
}

/** What the writer sees before each turn. */
export interface WriterTurn {
  readonly turn: number;
  readonly turnsLeft: number;
  readonly lines: readonly CvLine[];
  readonly refused: readonly RefusedLine[];
}

export interface LoopWriter {
  /** The next edits, or none when the writer is done. */
  readonly next: (turn: WriterTurn) => Promise<readonly LineEdit[]>;
}

export interface LineQuestion {
  readonly line: CvLine;
  readonly passages: readonly EvidencePassage[];
  readonly questions: readonly LineReason[];
}

/** Reads the lines of a turn against their passages in one call. */
export interface LineReader {
  /** The reasons a line cannot stand, by line id; a line it leaves out stands. */
  readonly read: (
    lines: readonly LineQuestion[],
  ) => Promise<ReadonlyMap<string, readonly LineReason[]>>;
}

export interface WritingLoopResult {
  readonly lines: readonly CvLine[];
  readonly refused: readonly RefusedLine[];
  readonly turns: number;
  readonly stopped: "writer-done" | "turn-limit";
}

function withLine(lines: readonly CvLine[], edit: LineEdit & { op: "write" }): readonly CvLine[] {
  const line: CvLine = { id: edit.id, text: edit.text, sources: edit.sources };
  if (lines.some(({ id }) => id === line.id)) {
    return lines.map((kept) => (kept.id === line.id ? line : kept));
  }
  const at = lines.findIndex(({ id }) => id === edit.after);
  return at === -1 ? [...lines, line] : [...lines.slice(0, at + 1), line, ...lines.slice(at + 1)];
}

export async function runWritingLoop(input: {
  readonly evidence: readonly EvidencePassage[];
  readonly writer: LoopWriter;
  readonly reader: LineReader;
  readonly maxTurns: number;
  readonly lines?: readonly CvLine[];
}): Promise<WritingLoopResult> {
  const check = createLineCheck(input.evidence);
  let lines = input.lines ?? [];
  let refused = new Map<string, RefusedLine>();
  for (let turn = 1; turn <= input.maxTurns; turn += 1) {
    const edits = await input.writer.next({
      turn,
      turnsLeft: input.maxTurns - turn,
      lines,
      refused: [...refused.values()],
    });
    if (edits.length === 0) {
      return { lines, refused: [...refused.values()], turns: turn - 1, stopped: "writer-done" };
    }
    const checked = edits
      .filter((edit) => edit.op === "write")
      .map((edit) => ({ edit, ...check(edit) }));
    const answers = await input.reader.read(
      checked
        .filter((entry) => entry.refused.length === 0)
        .map(({ edit, questions }) => ({
          line: { id: edit.id, text: edit.text, sources: edit.sources },
          passages: input.evidence.filter(({ id }) => edit.sources.includes(id)),
          questions,
        })),
    );
    refused = new Map(refused);
    for (const edit of edits) {
      if (edit.op === "write") continue;
      lines = lines.filter(({ id }) => id !== edit.id);
      refused.delete(edit.id);
    }
    for (const entry of checked) {
      const { edit } = entry;
      const reasons = [...entry.refused, ...(answers.get(edit.id) ?? [])];
      if (reasons.length === 0) {
        lines = withLine(lines, edit);
        refused.delete(edit.id);
      } else {
        const line = { id: edit.id, text: edit.text, sources: edit.sources };
        refused.set(edit.id, { line, reasons });
      }
    }
  }
  return { lines, refused: [...refused.values()], turns: input.maxTurns, stopped: "turn-limit" };
}
