import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type { AuthorArtifactProposal } from "@draft-loop/schemas";

import { dateRangeTexts, hasUnsupportedDateRange } from "./uncovered-text-grounding.js";

type ProposalSection = AuthorArtifactProposal["sections"][number];
type ProposalBlock = ProposalSection["blocks"][number];

function stripMarkdownIdentityFormatting(value: string): string {
  return value
    .replace(/^\s{0,3}#{1,6}\s*/u, "")
    .replace(
      /\*\*(.*?)\*\*|__(.*?)__|\*(.*?)\*|_(.*?)_/gu,
      (_match, bold, boldUnderscore, italic, italicUnderscore) =>
        bold ?? boldUnderscore ?? italic ?? italicUnderscore ?? "",
    );
}

function normalizeIdentity(value: string): string {
  return stripMarkdownIdentityFormatting(value)
    .normalize("NFKC")
    .replace(/\s+/gu, " ")
    .trim()
    .toLocaleLowerCase("en-US");
}

function containsWholeEmployerIdentity(line: string, employer: string): boolean {
  const escapedEmployer = employer.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&").replace(/\s+/gu, "\\s+");
  const employerPattern = new RegExp(
    `(?<![\\p{L}\\p{N}])${escapedEmployer}(?![\\p{L}\\p{N}])`,
    "u",
  );
  return employerPattern.test(normalizeIdentity(line));
}

/** Whether a line is a role's dates: it opens with a month or a year, after any mark or "Dates:" label. */
function opensWithDate(line: string): boolean {
  return /^[\s*_#(–-]*(?:\p{L}+[*_]*\s*:[*_]*\s*)?(?:\p{L}{3,9}\.?\s+|\d{1,2}\/)?(?:19|20)\d{2}(?!\d)/u.test(
    line,
  );
}

/**
 * Return true when a structured experience header states a date range that no
 * cited source line associates with the employer in the first field. The line
 * right after the employer's counts when the employer's states no range of its
 * own: many CVs put the dates below the role (#4006).
 * This checks literal identity and date co-occurrence only; it does not infer
 * aliases or employer ownership from broader career context.
 */
export function hasUnsupportedEmployerHeaderRange(
  section: Pick<ProposalSection, "kind">,
  block: Pick<ProposalBlock, "type" | "text">,
  citedEvidenceChunks: readonly string[],
): boolean {
  if (section.kind !== "experience" || block.type !== "paragraph") return false;

  const fields = block.text.split("|");
  if (fields.length < 2) return false;

  const employer = normalizeIdentity(fields[0] ?? "");
  const statedRanges = dateRangeTexts(fields.slice(1).join("|"));
  if (employer.length === 0 || statedRanges.length === 0) return false;

  const employerLines = citedEvidenceChunks.flatMap((chunk) => {
    const lines = chunk.split(/\r\n|\n|\r/u).filter((line) => line.trim() !== "");
    return lines.flatMap((line, index) => {
      if (!containsWholeEmployerIdentity(line, employer)) return [];
      const below = lines[index + 1];
      return below === undefined || dateRangeTexts(line).length > 0 || !opensWithDate(below)
        ? [line]
        : [line, below];
    });
  });
  return statedRanges.some(
    (range) => !employerLines.some((line) => !hasUnsupportedDateRange(range, [line])),
  );
}

/**
 * The passages a block cites, with those that follow each other in one source joined. Evidence is
 * split at blank lines, so a role and the dates below it are often two passages (#4006).
 */
export function citedPassages(
  block: Pick<ProposalBlock, "claims">,
  retrievedEvidence: readonly Pick<
    ScoredEvidenceChunk,
    "id" | "sourceId" | "lineStart" | "lineEnd" | "text"
  >[],
): readonly string[] {
  const cited = new Set(
    block.claims
      .filter(({ substantive }) => substantive)
      .flatMap(({ evidenceChunkIds }) => evidenceChunkIds),
  );
  const passages: { sourceId: string; lineEnd: number; text: string }[] = [];
  const inOrder = retrievedEvidence
    .filter(({ id }) => cited.has(id))
    .sort((left, right) => left.lineStart - right.lineStart);
  for (const { sourceId, lineStart, lineEnd, text } of inOrder) {
    const before = passages.findLast((passage) => passage.sourceId === sourceId);
    // One blank line apart at most: anything further may belong to another role.
    if (before !== undefined && lineStart > before.lineEnd && lineStart - before.lineEnd <= 2) {
      before.lineEnd = lineEnd;
      before.text += `\n${text}`;
    } else passages.push({ sourceId, lineEnd, text });
  }
  return passages.map(({ text }) => text);
}
