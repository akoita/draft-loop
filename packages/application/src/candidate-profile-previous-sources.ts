import type { ingestBytes as defaultIngestBytes } from "@draft-loop/ingestion";
import type { CanonicalCandidateProfileVersionRecord } from "@draft-loop/storage";
import type { CandidateKnowledgeRunStore } from "@draft-loop/storage/run-knowledge-store";

import type { CanonicalCandidateProfileExtractionMaterial } from "./candidate-profile-extraction.js";
import type { PreviousSourceText } from "./candidate-profile-section-reuse.js";
import { referenceKey } from "./canonical-profile-fact-keys.js";

interface PreviousSourceDependencies {
  readonly storeRoots: readonly string[];
  readonly openKnowledgeStore: (root: string) => Promise<CandidateKnowledgeRunStore>;
  readonly ingestBytes: typeof defaultIngestBytes;
}

/**
 * The text of each source version the latest profile read, for sources that have another version
 * now, keyed by the current reference. A version that cannot be read is left out: its source is
 * then read whole, as without section reuse.
 */
export async function readPreviousSourceTexts(
  latest: CanonicalCandidateProfileVersionRecord | undefined,
  materials: readonly CanonicalCandidateProfileExtractionMaterial[],
  dependencies: PreviousSourceDependencies,
): Promise<ReadonlyMap<string, PreviousSourceText>> {
  const texts = new Map<string, PreviousSourceText>();
  const wanted = (latest?.profile.candidateKnowledgeSelection?.entries ?? []).flatMap((entry) =>
    entry.sources.flatMap((source) => {
      const material = materials.find(
        ({ reference }) =>
          reference.storeId === entry.storeId &&
          reference.knowledgeBaseId === entry.knowledgeBaseId &&
          reference.sourceId === source.sourceId,
      );
      if (material === undefined || material.reference.versionId === source.versionId) return [];
      return [{ material, reference: { ...material.reference, versionId: source.versionId } }];
    }),
  );
  if (wanted.length === 0) return texts;

  for (const root of new Set(dependencies.storeRoots)) {
    let handle: CandidateKnowledgeRunStore | undefined;
    try {
      handle = await dependencies.openKnowledgeStore(root);
      const storeId = handle.descriptor.id;
      for (const { material, reference } of wanted) {
        if (reference.storeId !== storeId) continue;
        const content = await handle.readManagedCandidateKnowledgeSourceVersion(
          reference.knowledgeBaseId,
          reference.sourceId,
          reference.versionId,
        );
        if (content === undefined || content.metadata.mediaType !== material.mediaType) continue;
        const { source } = await dependencies.ingestBytes(
          { path: material.id, mediaType: content.metadata.mediaType },
          content.bytes,
          { maxSourceBytes: content.metadata.sizeBytes || 1 },
        );
        if (source === null || source.checksum !== content.metadata.checksum) continue;
        texts.set(referenceKey(material.reference), { reference, text: source.text });
      }
    } catch {
      // Reading less is only an economy: without the earlier text the source is read whole.
    } finally {
      await handle?.close().catch(() => undefined);
    }
  }
  return texts;
}
