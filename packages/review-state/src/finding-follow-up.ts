import { omissionEvidenceId, type RunSnapshot } from "@draft-loop/orchestrator";
import type { FindingFollowUp } from "@draft-loop/schemas/findings-report";
import type { RunRecordFinding } from "@draft-loop/schemas/run-record";

/*
 * What became of a finding in the next round (#4178). Every draft gets new section, block and
 * claim ids, so a finding is matched by the text and the place it points to, never by those ids.
 * A reviewer that does not raise a finding again has not said that it is corrected: only a line
 * that changed or left can be, so an unchanged line is told apart.
 */

type Draft = NonNullable<RunSnapshot["artifact"]>;

/** The draft the reviewer read in one round. */
export interface RoundDraft {
  readonly round: number;
  readonly artifact: Draft;
}

/** Each round's last written draft, from the run's executions. */
export function roundDrafts(snapshot: Pick<RunSnapshot, "executionHistory">): RoundDraft[] {
  const drafts = new Map<number, Draft>();
  for (const { step, round, output } of snapshot.executionHistory) {
    if (step !== "author" && step !== "revision") continue;
    if (typeof output !== "object" || output === null || !("sections" in output)) continue;
    drafts.set(round, output as Draft);
  }
  return [...drafts].map(([round, artifact]) => ({ round, artifact }));
}

const spaced = (text: string) => text.normalize("NFC").replace(/\s+/gu, " ").trim();
const textOf = (artifact: Draft) =>
  artifact.sections.flatMap(({ title, blocks }) => [
    spaced(title),
    ...blocks.map((b) => spaced(b.text)),
  ]);

/** The draft text a finding points to, and where that text stands. */
interface Place {
  readonly kind: "line" | "section";
  readonly text: string;
  readonly position: string;
}

function placeOf(finding: RunRecordFinding, drafts: readonly RoundDraft[]): Place | undefined {
  for (const { artifact } of drafts) {
    const seen = new Map<string, number>();
    const blockId = artifact.claims.find(({ id }) => id === finding.claimId)?.blockId;
    for (const section of artifact.sections) {
      const nth = seen.get(section.kind) ?? 0;
      seen.set(section.kind, nth + 1);
      const at = `${section.kind}#${nth}`;
      const index = section.blocks.findIndex(({ id }) => id === blockId);
      const block = section.blocks[index];
      if (block !== undefined) {
        return { kind: "line", text: spaced(block.text), position: `${at}/${index}` };
      }
      if (finding.claimId === undefined && section.id === finding.sectionId) {
        const text = section.blocks.map((b) => spaced(b.text)).join("\n");
        return { kind: "section", text, position: at };
      }
    }
  }
  return undefined;
}

/** The keys one finding answers to: the same code on the same text, or at the same place. */
export function findingKeys(
  finding: RunRecordFinding,
  drafts: readonly RoundDraft[],
): readonly string[] {
  const evidence = omissionEvidenceId(finding);
  const base = [finding.code, finding.requirementId, evidence].join("|");
  if (finding.claimId === undefined && finding.sectionId === undefined) return [base];
  const place = placeOf(finding, drafts);
  // Without the drafts, the ids are all there is to compare.
  if (place === undefined) return [`${base}|${finding.sectionId}|${finding.claimId}`];
  return [`${base}|text|${place.text}`, `${base}|at|${place.position}`];
}

/** The words a message quotes from the draft, long enough to be told from any other line. */
function quotesOf(message: string): string[] {
  return [...message.matchAll(/[«“"`]\s*([^»”"`]{12,}?)\s*[»”"`]/gu)].map((match) =>
    spaced(match[1] ?? "").replace(/(?:…|\.\.\.)$/u, ""),
  );
}

/** What became of a finding the next round does not raise again. */
export function followUpOf(
  finding: RunRecordFinding,
  drafts: readonly RoundDraft[],
  nextRound: number,
): FindingFollowUp {
  const next = drafts.find(({ round }) => round === nextRound)?.artifact;
  if (next === undefined) return "not-raised";
  const lines = textOf(next);
  const place = placeOf(finding, drafts);
  const before = place?.text ?? "";
  // The exact words a message quotes from the flagged text say more than the whole section.
  const quoted = quotesOf(finding.message).filter((quote) => before.includes(quote));
  if (quoted.length > 0) {
    return quoted.some((quote) => lines.some((line) => line.includes(quote)))
      ? "text-unchanged"
      : "text-changed";
  }
  if (place === undefined) return "not-raised";
  if (place.kind === "line") return lines.includes(before) ? "text-unchanged" : "text-changed";
  // A section can change in a line the finding is not about, so only an equal one is certain.
  const same = next.sections.some(
    ({ blocks }) => blocks.map((b) => spaced(b.text)).join("\n") === before,
  );
  return same ? "text-unchanged" : "not-raised";
}
