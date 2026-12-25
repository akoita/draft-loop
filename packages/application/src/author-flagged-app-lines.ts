import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type {
  ArtifactEvidenceReference,
  AuthorArtifactProposal,
  DraftArtifact,
  EvidenceSource,
} from "@draft-loop/schemas";
import type { ValidationIssue } from "@draft-loop/validation";

import { groundAuthorProposal } from "./author-grounded-filter.js";
import {
  headersOverWriterLines,
  isAppWrittenBlock,
  withoutAppWrittenBlocks,
} from "./author-revision-base.js";
import { restoredSectionPrefix } from "./author-section-restore.js";
import { splitSharedAppLines } from "./author-shared-app-line.js";

/*
 * A finding on a line the app added must be fixable (#4004). The app takes its own lines out of
 * a revision's base and adds them again word for word, so a finding on one came back every round:
 * the writer never saw the line. A flagged line is now handed to the writer, citing the retrieved
 * passage its source quote comes from, and the app does not add it again. A line with a blocking
 * finding that no retrieved passage states cannot be handed over, so it is left out.
 */

type Section = DraftArtifact["sections"][number];
type Block = Section["blocks"][number];

export interface RevisionBase {
  /** What the writer revises: its own lines and the app's lines handed to it. */
  readonly artifact: DraftArtifact;
  /** The app's lines, by block id, that the app must not add again in this round. */
  readonly settled: ReadonlySet<string>;
}

export interface RevisionBaseInput {
  readonly artifact: DraftArtifact;
  readonly findings: readonly Pick<ValidationIssue, "claimId" | "blockId" | "severity">[];
  readonly retrievedEvidence: readonly ScoredEvidenceChunk[];
  readonly evidenceManifest: readonly Pick<EvidenceSource, "id" | "path" | "checksum">[];
  /** The person asked for a change in their own words, which can concern any line. */
  readonly directed?: boolean;
}

const spaced = (text: string) => text.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();

/** The retrieved passage that holds a quote of the candidate's material, its own source first. */
function passageOf(
  reference: ArtifactEvidenceReference,
  input: RevisionBaseInput,
): ScoredEvidenceChunk | undefined {
  const quote = spaced(reference.excerpt);
  if (quote === "") return undefined;
  const holding = input.retrievedEvidence.filter(({ text }) => spaced(text).includes(quote));
  return (
    holding.find(({ sourceId }) => reference.sourcePath.endsWith(`/${sourceId}`)) ?? holding[0]
  );
}

/** The claims of a line, each citing retrieved passages; undefined when one has none. */
function handedClaims(block: Block, input: RevisionBaseInput): DraftArtifact["claims"] | undefined {
  const manifest = new Map(input.evidenceManifest.map((source) => [source.id, source]));
  const claims: DraftArtifact["claims"] = [];
  const chunkIds: string[][] = [];
  for (const claim of input.artifact.claims.filter(({ blockId }) => blockId === block.id)) {
    const passages = new Map<string, ScoredEvidenceChunk>();
    for (const reference of claim.evidence) {
      const passage = passageOf(reference, input);
      if (passage !== undefined && manifest.has(passage.sourceId)) {
        passages.set(passage.id, passage);
      }
    }
    if (passages.size === 0) return undefined;
    chunkIds.push([...passages.keys()]);
    claims.push({
      ...claim,
      evidence: [...passages.values()].map((chunk) => {
        const source = manifest.get(chunk.sourceId);
        return {
          sourcePath: source?.path ?? "",
          ...(source === undefined ? {} : { sourceChecksum: source.checksum }),
          locator: `line:${chunk.lineStart}-${chunk.lineEnd}`,
          excerpt: chunk.text,
        };
      }),
    });
  }
  if (claims.length === 0) return undefined;
  // A line that does not pass grounding would refuse every edit of the revision with it.
  const proposal = {
    sections: [
      {
        title: "Line",
        kind: "projects",
        blocks: [
          {
            type: block.type,
            text: block.text,
            claims: claims.map(({ text, substantive }, index) => ({
              text,
              substantive,
              evidenceChunkIds: chunkIds[index] ?? [],
            })),
          },
        ],
      },
    ],
  } as unknown as AuthorArtifactProposal;
  const grounded = groundAuthorProposal(proposal, input.retrievedEvidence);
  return "failed" in grounded || grounded.removedBlocks + grounded.shortenedBlocks > 0
    ? undefined
    : claims;
}

/** The lines that move together: a section the app wrote whole, else a line and its app header. */
function groupOf(section: Section, index: number): readonly Block[] {
  const block = section.blocks[index] as Block;
  if (block.id.startsWith(restoredSectionPrefix)) return section.blocks;
  if (block.type !== "bullet") return [block];
  const header = section.blocks.slice(0, index).findLast(({ type }) => type !== "bullet");
  return header !== undefined && isAppWrittenBlock(header.id) ? [header, block] : [block];
}

/** The draft a revision starts from, with the app's flagged lines handed to the writer. */
export function revisionBase(request: RevisionBaseInput): RevisionBase {
  const { artifact, spared } = splitSharedAppLines(request.artifact, request.findings);
  const input = { ...request, artifact };
  const claimBlocks = new Map(artifact.claims.map(({ id, blockId }) => [id, blockId]));
  const flagged = new Set<string>();
  const blocking = new Set<string>();
  for (const { claimId, blockId, severity } of input.findings) {
    const id = claimBlocks.get(claimId ?? "") ?? blockId;
    if (id === undefined || !isAppWrittenBlock(id)) continue;
    flagged.add(id);
    if (severity === "error") blocking.add(id);
  }
  const handed = new Map<string, DraftArtifact["claims"]>();
  const settled = new Set<string>();
  for (const section of artifact.sections) {
    section.blocks.forEach((block, index) => {
      if (!isAppWrittenBlock(block.id)) return;
      if (!flagged.has(block.id) && input.directed !== true) return;
      const group = groupOf(section, index).map((member) => ({
        id: member.id,
        claims: handed.get(member.id) ?? handedClaims(member, input),
      }));
      if (group.every(({ claims }) => claims !== undefined)) {
        for (const { id, claims } of group) handed.set(id, claims ?? []);
        settled.add(block.id);
      } else if (blocking.has(block.id)) settled.add(block.id);
    });
  }
  // The rest of a shared line goes to the writer with the flagged part, whose place it had (#4102).
  for (const block of artifact.sections.flatMap(({ blocks }) => blocks)) {
    if (!spared.has(block.id) || handed.has(block.id)) continue;
    const claims = handedClaims(block, input);
    if (claims !== undefined) handed.set(block.id, claims);
  }
  // A job line over the writer's own lines stays; citing passages, a targeted edit can keep it.
  const heading = headersOverWriterLines(artifact);
  for (const block of artifact.sections.flatMap(({ blocks }) => blocks)) {
    if (!heading.has(block.id) || handed.has(block.id)) continue;
    const claims = handedClaims(block, input);
    if (claims !== undefined) handed.set(block.id, claims);
  }
  if (handed.size === 0) return { artifact: withoutAppWrittenBlocks(artifact), settled };
  const base = withoutAppWrittenBlocks(artifact, new Set(handed.keys()));
  return {
    artifact: {
      ...base,
      claims: base.claims.flatMap((claim) => {
        const claims = handed.get(claim.blockId);
        return claims === undefined ? [claim] : claims.filter(({ id }) => id === claim.id);
      }),
    },
    settled,
  };
}
