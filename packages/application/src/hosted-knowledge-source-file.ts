import type { BlobStoragePort } from "@draft-loop/storage";

import {
  HostedKnowledgeIntakeError,
  type HostedKnowledgeIntakeRecords,
  type HostedKnowledgeSourceView,
} from "./hosted-knowledge-intake.js";

/** One version of a source's stored file, as the person downloads it. */
export interface HostedKnowledgeSourceFile {
  readonly source: HostedKnowledgeSourceView["source"];
  readonly version: HostedKnowledgeSourceView["latestVersion"];
  readonly bytes: Uint8Array;
}

/** What reading a source's file needs: the source's records and where its bytes are kept. */
export interface HostedKnowledgeSourceFileReaders {
  readonly records: Pick<
    HostedKnowledgeIntakeRecords,
    | "getCandidateKnowledgeBase"
    | "listCandidateKnowledgeSources"
    | "listCandidateKnowledgeSourceVersions"
    | "getManagedCandidateKnowledgeSourceVersion"
  >;
  readonly blobs: Pick<BlobStoragePort, "get">;
}

/**
 * The stored bytes of one source's version, the latest unless one is named, checked against the
 * version's recorded checksum and size. An unknown base, source or version is `source_not_found`; a version whose bytes the
 * service does not hold, or that no longer match, is `source_file_unavailable` and is never sent.
 */
export async function readHostedKnowledgeSourceFile(
  readers: HostedKnowledgeSourceFileReaders,
  knowledgeBaseId: string,
  sourceId: string,
  versionId?: string,
): Promise<HostedKnowledgeSourceFile> {
  const { records, blobs } = readers;
  const notFound = new HostedKnowledgeIntakeError("source_not_found", "No such source.");
  if ((await records.getCandidateKnowledgeBase(knowledgeBaseId)) === undefined) throw notFound;
  const source = (await records.listCandidateKnowledgeSources(knowledgeBaseId)).find(
    (candidate) => candidate.id === sourceId,
  );
  if (source === undefined) throw notFound;
  const versions = await records.listCandidateKnowledgeSourceVersions(knowledgeBaseId, sourceId);
  const version =
    versionId === undefined ? versions.at(-1) : versions.find(({ id }) => id === versionId);
  if (version === undefined) throw notFound;

  const unavailable = new HostedKnowledgeIntakeError(
    "source_file_unavailable",
    "The stored file is missing or no longer matches what was uploaded.",
  );
  const managed = await records.getManagedCandidateKnowledgeSourceVersion(
    knowledgeBaseId,
    sourceId,
    version.id,
  );
  if (managed === undefined) throw unavailable;
  const bytes = await blobs.get({
    location: managed.location,
    checksum: version.checksum,
    sizeBytes: version.sizeBytes,
  });
  if (bytes === undefined || bytes.byteLength !== version.sizeBytes) throw unavailable;
  return { source, version, bytes };
}
