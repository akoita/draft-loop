import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type { AuthorArtifactProposal } from "@draft-loop/schemas";

import { type CompleteCvProposalIssue, completeCvProposalIssues } from "./complete-cv.js";

type ProposalSection = AuthorArtifactProposal["sections"][number];
type ProposalBlock = ProposalSection["blocks"][number];
type ProposalClaim = ProposalBlock["claims"][number];

/*
 * How grounding shortens a line, and how it keeps a claim the writer cited to the wrong passage.
 *
 * A shortened line used to be its remaining claims joined with semicolons, in the order the
 * writer listed them. A role header such as "Title | Employer | dates, City" came out as
 * "Title; dates; City", and a bullet came out as a list of fragments in another order. The line
 * is now cut out of the writer's own text: what stays keeps its order and its punctuation, and
 * nothing is added.
 */

interface Span {
  readonly start: number;
  readonly end: number;
}

const wordCharacter = /[\p{L}\p{N}]/u;

/** Where each claim's text sits in the block text, in claim order; undefined when one is absent. */
function claimSpans(text: string, claims: readonly ProposalClaim[]): readonly Span[] | undefined {
  const lowered = text.toLocaleLowerCase("en-US");
  if (lowered.length !== text.length) return undefined;
  const taken: Span[] = [];
  for (const claim of claims) {
    const wanted = claim.text.trim().toLocaleLowerCase("en-US");
    if (wanted === "") return undefined;
    let from = 0;
    let found: Span | undefined;
    // A claim inside another one has no words of its own: it takes the first place it reads at.
    let shared: Span | undefined;
    for (;;) {
      const start = lowered.indexOf(wanted, from);
      if (start === -1) break;
      const span = { start, end: start + wanted.length };
      if (!taken.some((other) => span.start < other.end && other.start < span.end)) {
        found = span;
        break;
      }
      shared ??= span;
      from = start + 1;
    }
    found ??= shared;
    if (found === undefined) return undefined;
    taken.push(found);
  }
  return taken;
}

function holdsWord(text: string): boolean {
  return wordCharacter.test(text);
}

/** A kept part that can open a sentence: "Senior", "2024", not "and". */
const opensSentence = /^["'“‘«([]*\s*[\p{Lu}\p{N}]/u;
/** A sentence end, with any closing quote or bracket, right before the next kept part. */
const sentenceEnd = /([.!?…])["'”’»)\]]*\s+$/u;

/**
 * The punctuation that joined two kept parts, from the text that stood between them. When a cut
 * claim ended its sentence, the kept part before it now does, so the sentence end stays and not
 * the comma that led to the claim (#4168).
 */
function separatorOf(gap: string, next: string): string {
  const ending = sentenceEnd.exec(gap)?.[1];
  if (ending !== undefined && opensSentence.test(next)) return `${ending} `;
  const leading = /^[^\p{L}\p{N}]*/u.exec(gap)?.[0] ?? "";
  if (/\S/u.test(leading)) return /\s$/u.test(leading) ? leading : `${leading} `;
  const trailing = /[^\p{L}\p{N}]*$/u.exec(gap)?.[0] ?? "";
  if (/\S/u.test(trailing)) return /\s$/u.test(trailing) ? trailing.trimStart() : `${trailing} `;
  return "; ";
}

/**
 * The block cut down to its kept substantive claims, in the writer's own text.
 *
 * The words between two kept claims stay when no dropped claim stood there. When the line's own
 * wording failed grounding, `gapAllowed` judges each such stretch with its neighbouring claims,
 * and a stretch it refuses is cut. Returns undefined when a claim cannot be found in the text;
 * the caller then joins the claims as before.
 */
export function shortenedInPlace(
  block: ProposalBlock,
  drop: ReadonlySet<number>,
  gapAllowed?: (local: ProposalBlock) => boolean,
): ProposalBlock | undefined {
  const substantive = block.claims
    .map((claim, index) => ({ claim, index }))
    .filter(({ claim }) => claim.substantive);
  const spans = claimSpans(
    block.text,
    substantive.map(({ claim }) => claim),
  );
  if (spans === undefined) return undefined;
  const placed = substantive
    .map(({ index }, at) => ({ dropped: drop.has(index), span: spans[at] as Span }))
    .sort((left, right) => left.span.start - right.span.start);
  const kept: Span[] = [];
  for (const { dropped, span } of placed) {
    if (dropped) continue;
    const before = kept.at(-1);
    if (before !== undefined && span.start < before.end) {
      kept[kept.length - 1] = { start: before.start, end: Math.max(before.end, span.end) };
    } else kept.push(span);
  }
  const first = kept[0];
  const last = kept[kept.length - 1];
  if (first === undefined || last === undefined) return undefined;
  const claims = block.claims.filter((claim, index) => claim.substantive && !drop.has(index));
  const keepsGap = (start: number, end: number, localStart: number, localEnd: number) => {
    if (!holdsWord(block.text.slice(start, end))) return true;
    if (placed.some(({ dropped, span }) => dropped && span.start < end && span.end > start))
      return false;
    if (gapAllowed === undefined) return true;
    return gapAllowed({ ...block, text: block.text.slice(localStart, localEnd).trim(), claims });
  };
  let text = keepsGap(0, first.start, 0, first.end) ? block.text.slice(0, first.start) : "";
  for (const [at, span] of kept.entries()) {
    const before = kept[at - 1];
    if (before !== undefined) {
      const gap = block.text.slice(before.end, span.start);
      text += keepsGap(before.end, span.start, before.start, span.end)
        ? gap
        : separatorOf(gap, block.text.slice(span.start, span.end));
    }
    text += block.text.slice(span.start, span.end);
  }
  if (keepsGap(last.end, block.text.length, last.start, block.text.length))
    text += block.text.slice(last.end);
  return { ...block, text: text.trim(), claims };
}

const recitableCodes = new Set<string>(["unsupported_claim", "factual_invariant_violation"]);

/**
 * Point a claim that failed on its own citation at the passages its line cites.
 *
 * A writer often cites the right passages for a line but attaches one claim, such as the
 * employer's name in a role header, to a neighbouring passage that does not state it. Dropping
 * that claim loses a fact the line's own evidence supports. Each failing claim is checked again
 * against every passage the block's substantive claims cite, with the same rules; it is changed
 * only when that check passes. `tried` holds the claims already looked at, so a claim is tried
 * once. Returns undefined when nothing changed.
 */
export function recitedWithinBlocks(
  proposal: AuthorArtifactProposal,
  issues: readonly CompleteCvProposalIssue[],
  retrievedEvidence: readonly ScoredEvidenceChunk[],
  tried: Set<string>,
): AuthorArtifactProposal | undefined {
  const replacements = new Map<string, ProposalClaim>();
  for (const { code, path } of issues) {
    const [sections, sectionIndex, blocks, blockIndex, field, claimIndex] = path;
    if (
      sections !== "sections" ||
      blocks !== "blocks" ||
      field !== "claims" ||
      typeof sectionIndex !== "number" ||
      typeof blockIndex !== "number" ||
      typeof claimIndex !== "number" ||
      !recitableCodes.has(code)
    ) {
      continue;
    }
    const key = `${sectionIndex}:${blockIndex}:${claimIndex}`;
    const section = proposal.sections[sectionIndex];
    const block = section?.blocks[blockIndex];
    const claim = block?.claims[claimIndex];
    if (section === undefined || block === undefined || claim === undefined) continue;
    const triedKey = `${block.text}\u0000${claim.text}`;
    if (replacements.has(key) || tried.has(triedKey)) continue;
    tried.add(triedKey);
    const cited = [
      ...new Set(
        block.claims
          .filter((other) => other.substantive)
          .flatMap((other) => other.evidenceChunkIds),
      ),
    ];
    if (cited.length === claim.evidenceChunkIds.length) continue;
    const recited = { ...claim, evidenceChunkIds: cited };
    const alone: AuthorArtifactProposal = {
      sections: [{ ...section, blocks: [{ ...block, text: claim.text, claims: [recited] }] }],
    };
    const fails = completeCvProposalIssues(alone, retrievedEvidence).some(
      (issue) => issue.path[4] === "claims",
    );
    if (!fails) replacements.set(key, recited);
  }
  if (replacements.size === 0) return undefined;
  return {
    sections: proposal.sections.map((section, sectionIndex) => ({
      ...section,
      blocks: section.blocks.map((block, blockIndex) => {
        const prefix = `${sectionIndex}:${blockIndex}:`;
        if (![...replacements.keys()].some((key) => key.startsWith(prefix))) return block;
        return {
          ...block,
          claims: block.claims.map(
            (claim, claimIndex) => replacements.get(`${prefix}${claimIndex}`) ?? claim,
          ),
        };
      }),
    })),
  };
}
