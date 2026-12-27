import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import type { ArtifactEvidenceReference, DraftArtifact } from "@draft-loop/schemas";

import { buildArtifactAsWritten } from "../author-output.js";
import type { EvidencePassage } from "./line-check.js";
import { type CvDraft, type CvSlot, proposalOfDraft, shownSections } from "./line-format.js";
import { headingsAbove } from "./passage-headings.js";

/*
 * Between the run's artifact and the CV under way (#4188). The writer sees short ids for lines,
 * sections and passages; the artifact carries the application's own ids and the evidence excerpts.
 *
 * A draft under revision can cite text the run did not retrieve, such as a line the candidate
 * edited with their own source. Those passages are kept beside the retrieved ones, so the line
 * keeps its source and the writer can build on it.
 */

const keptPassagePrefix = "kept-passage-";

export interface DraftEvidence {
  /** Every passage a line may cite, by the short id the models see. */
  readonly passages: readonly EvidencePassage[];
  /** The passages the run did not retrieve, which each writer turn is sent again. */
  readonly kept: readonly EvidencePassage[];
  /** The CV a revision starts from; absent for a first draft. */
  readonly draft?: CvDraft;
  /** The writer's id of each block, claim and section of the draft under revision. */
  readonly names: ReadonlyMap<string, string>;
  /** The artifact of a CV under way, and the writer's id of each block and section in it. */
  readonly build: (draft: CvDraft) => {
    readonly artifact: DraftArtifact;
    readonly names: ReadonlyMap<string, string>;
  };
}

const referenceKey = ({
  sourcePath,
  sourceChecksum,
  locator,
  excerpt,
}: ArtifactEvidenceReference): string =>
  JSON.stringify([sourcePath, sourceChecksum ?? null, locator ?? null, excerpt]);

export function draftEvidence(input: {
  readonly executionId: string;
  readonly context: Pick<ContextSnapshot, "language" | "evidenceManifest">;
  readonly retrievedEvidence: readonly ScoredEvidenceChunk[];
  /** The models' short id of a passage. */
  readonly aliasOf: (chunkId: string) => string;
  readonly currentArtifact: DraftArtifact | null;
}): DraftEvidence {
  const { context, currentArtifact, aliasOf } = input;
  const chunks = new Map(input.retrievedEvidence.map((chunk) => [aliasOf(chunk.id), chunk]));
  const above = headingsAbove(input.retrievedEvidence);
  const paths = new Map(context.evidenceManifest.map((source) => [source.id as string, source]));
  const aliasByReference = new Map<string, string>();
  for (const [alias, { sourceId, lineStart, lineEnd, text }] of chunks) {
    const source = paths.get(sourceId);
    if (source === undefined) continue;
    const reference = {
      sourcePath: source.path,
      sourceChecksum: source.checksum,
      locator: `line:${lineStart}-${lineEnd}`,
      excerpt: text,
    };
    aliasByReference.set(referenceKey(reference), alias);
  }

  const keptReferences = new Map<string, ArtifactEvidenceReference>();
  const aliasOfReference = (reference: ArtifactEvidenceReference): string => {
    const key = referenceKey(reference);
    const known = aliasByReference.get(key);
    if (known !== undefined) return known;
    const alias = `K${keptReferences.size + 1}`;
    keptReferences.set(alias, reference);
    aliasByReference.set(key, alias);
    return alias;
  };

  const names = new Map<string, string>();
  const draft = currentArtifact === null ? undefined : draftOf(currentArtifact, aliasOfReference);
  function draftOf(
    artifact: DraftArtifact,
    alias: (reference: ArtifactEvidenceReference) => string,
  ): CvDraft {
    const slots: CvSlot[] = [];
    const sections = artifact.sections.map(({ id, title, kind, blocks }, index) => {
      const section = `S${index + 1}`;
      names.set(id, section);
      for (const block of blocks) {
        const line = `L${slots.length + 1}`;
        const claims = artifact.claims.filter(({ blockId }) => blockId === block.id);
        names.set(block.id, line);
        for (const claim of claims) names.set(claim.id, line);
        const sources = [...new Set(claims.flatMap(({ evidence }) => evidence.map(alias)))];
        const { type, text } = block;
        slots.push({ id: line, section, line: { id: line, type, text, sources } });
      }
      return { id: section, title, kind };
    });
    return { sections, slots };
  }

  const kept = [...keptReferences].map(([id, { excerpt }]) => ({ id, text: excerpt }));
  const buildContext = {
    language: context.language,
    evidenceManifest: [
      ...context.evidenceManifest,
      ...kept.map(({ id }) => ({
        id: `${keptPassagePrefix}${id}`,
        path: `${keptPassagePrefix}${id}`,
        checksum: "0".repeat(64),
      })),
    ],
  };
  const passagesToBuild: readonly ScoredEvidenceChunk[] = [
    ...[...chunks].map(([id, chunk]) => ({ ...chunk, id })),
    ...kept.map(({ id, text }, index) => ({
      id,
      workspaceId: "",
      sourceId: `${keptPassagePrefix}${id}`,
      ordinal: index,
      lineStart: 1,
      lineEnd: 1,
      checksum: "0".repeat(64),
      text,
      rank: 0,
    })),
  ];

  return {
    passages: [
      ...[...chunks].map(([alias, { id, text }]) => {
        const under = above.get(id)?.map(aliasOf) ?? [];
        return { id: alias, text, ...(under.length === 0 ? {} : { under }) };
      }),
      ...kept,
    ],
    kept,
    ...(draft === undefined ? {} : { draft }),
    names,
    build: (current) => {
      const built = buildArtifactAsWritten({
        proposal: proposalOfDraft(current),
        executionId: input.executionId,
        context: buildContext,
        retrievedEvidence: passagesToBuild,
        currentArtifact,
      });
      const artifact: DraftArtifact =
        kept.length === 0
          ? built
          : {
              ...built,
              claims: built.claims.map((claim) => ({
                ...claim,
                evidence: claim.evidence.map((reference) =>
                  reference.sourcePath.startsWith(keptPassagePrefix)
                    ? (keptReferences.get(reference.sourcePath.slice(keptPassagePrefix.length)) ??
                      reference)
                    : reference,
                ),
              })),
            };
      const shown = shownSections(current);
      return {
        artifact,
        names: new Map(
          artifact.sections.flatMap((section, index) => {
            const from = shown[index]?.id ?? section.title;
            const lines = current.slots.filter(
              (slot) => slot.section === from && slot.line !== undefined,
            );
            return [
              [section.id, from] as const,
              ...section.blocks.map((block, at) => [block.id, lines[at]?.id ?? block.id] as const),
            ];
          }),
        ),
      };
    },
  };
}
