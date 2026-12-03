/**
 * Recorded evaluations of a writer model's key-accomplishment recall (#3388). Each record is one
 * row of the parity page (`docs/evaluation/manual-parity.md`): the configuration that was scored,
 * when, and the result. A record states what was measured; it predicts nothing about another
 * configuration, so a note built from it says when the running one differs.
 */
export interface WriterRecallRecord {
  /** The writer model that drafted the scored CV. */
  readonly authorModelId: string;
  readonly criticModelId: string;
  /** The drafting rounds the scored run completed. */
  readonly rounds: number;
  /** The prompt versions of the scored run, where the parity page records them. */
  readonly authorPromptVersion?: string;
  readonly criticPromptVersion?: string;
  /** The day the draft was scored, `YYYY-MM-DD`. */
  readonly date: string;
  /** The parity page's reference letter. */
  readonly reference: string;
  /** Reference accomplishments the draft stated, out of `total`. */
  readonly recalled: number;
  readonly total: number;
}

/** The share of reference accomplishments a draft must recall (the parity page's exit bar). */
export const writerRecallBar = 0.85;

export const writerRecallRecords: readonly WriterRecallRecord[] = [
  {
    authorModelId: "claude-haiku-5-5",
    criticModelId: "claude-sonnet-5-5",
    rounds: 1,
    date: "2026-10-30",
    reference: "F",
    recalled: 9,
    total: 34,
  },
];

export type WriterRecallDifference = "critic" | "rounds";

/** What a screen tells the person about the chosen writer's recorded evaluation. */
export interface WriterRecallNote {
  readonly record: WriterRecallRecord;
  /** The bar, as a whole percentage. */
  readonly barPercent: number;
  readonly recallPercent: number;
  /** How the running configuration differs from the evaluated one; empty when it does not. */
  readonly differs: readonly WriterRecallDifference[];
  /** Writer models whose own latest record meets the bar; none is named without one. */
  readonly alternativeAuthorModelIds: readonly string[];
}

export interface RunningWriterConfiguration {
  readonly authorModelId: string;
  readonly criticModelId?: string | undefined;
  /** The rounds the run may take, or took. */
  readonly rounds?: number | undefined;
}

function latestByAuthor(
  records: readonly WriterRecallRecord[],
): ReadonlyMap<string, WriterRecallRecord> {
  const latest = new Map<string, WriterRecallRecord>();
  for (const record of records) {
    const known = latest.get(record.authorModelId);
    if (known === undefined || record.date > known.date) latest.set(record.authorModelId, record);
  }
  return latest;
}

const meetsBar = ({ recalled, total }: WriterRecallRecord): boolean =>
  total > 0 && recalled / total >= writerRecallBar;

/**
 * The note for a running configuration, or undefined when its writer has no record or its latest
 * record meets the bar. It never blocks a run.
 */
export function writerRecallNote(
  running: RunningWriterConfiguration,
  records: readonly WriterRecallRecord[] = writerRecallRecords,
): WriterRecallNote | undefined {
  const latest = latestByAuthor(records);
  const record = latest.get(running.authorModelId);
  if (record === undefined || meetsBar(record)) return undefined;
  const differs: WriterRecallDifference[] = [];
  if (running.criticModelId !== undefined && running.criticModelId !== record.criticModelId) {
    differs.push("critic");
  }
  if (running.rounds !== undefined && running.rounds !== record.rounds) differs.push("rounds");
  return {
    record,
    barPercent: Math.round(writerRecallBar * 100),
    recallPercent: Math.round((record.recalled / record.total) * 100),
    differs,
    alternativeAuthorModelIds: [...latest.values()].filter(meetsBar).map((r) => r.authorModelId),
  };
}
