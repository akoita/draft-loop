import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type { CrossEncoder, SemanticRelevanceFloor, TextEmbedder } from "@draft-loop/embeddings";
import type {
  AccomplishmentLedger,
  AccomplishmentLedgerEntry,
} from "@draft-loop/schemas/accomplishment-ledger";

import { accomplishmentLedgerEntryUsable } from "./accomplishment-ledger-corrections.js";
import { ledgerPlaces, type PlacingFact } from "./accomplishment-ledger-places.js";
import { withoutRepeatedEntries } from "./accomplishment-ledger-repeats.js";
import {
  buildRequirementEvidenceMap,
  type RequirementEvidenceMap,
  type RequirementEvidenceMapUnavailableReason,
} from "./requirement-evidence-map.js";
import { rerankRequirementEvidenceMap } from "./requirement-evidence-rerank.js";

/*
 * Matching job requirements to accomplishment ledger entries (#3538): the same hybrid retrieval
 * as the requirement-evidence map (meaning first, keyword additions, the local cross-encoder to
 * reorder when it is open), with each usable entry standing in for a chunk. An entry is usable on
 * a CV unless the candidate marked it wrong, never-say or interview-only. Candidates name entry
 * ids. No model call. The selection checks every entry with a model (#4102) and uses this match
 * only for an entry no call answered for.
 */

export interface MatchLedgerRequest {
  readonly requirements: readonly { readonly id: string; readonly text: string }[];
  readonly ledger: Pick<AccomplishmentLedger, "entries">;
  /** The profile's facts, which tell the roles that are one job; absent, each stands alone. */
  readonly facts?: readonly PlacingFact[];
  readonly embedder?: TextEmbedder;
  readonly unavailableReason?: RequirementEvidenceMapUnavailableReason;
  /** The opened cross-encoder; absent leaves the meaning order. */
  readonly encoder?: CrossEncoder;
  readonly floor?: SemanticRelevanceFloor;
  readonly limit?: number;
  readonly signal?: AbortSignal;
}

export interface LedgerRequirementMatch {
  /** Candidates per requirement; each `chunkId` is a ledger entry id. */
  readonly map: RequirementEvidenceMap;
  /** Entries the CV may use, in ledger order, without those another one repeats. */
  readonly usableEntryIds: readonly string[];
  /** The usable entries as retrieval read them, for the grader's input. */
  readonly eligible: readonly ScoredEvidenceChunk[];
}

/** True when the candidate lets the entry appear on a CV. */
export function ledgerEntryUsableOnCv(entry: AccomplishmentLedgerEntry): boolean {
  return accomplishmentLedgerEntryUsable(entry) && entry.review?.usage !== "interview-only";
}

/** What retrieval reads for an entry: what was done, its scale, outcome, consequence and skills. */
export function ledgerEntryText(entry: AccomplishmentLedgerEntry): string {
  return [entry.action, entry.scale, entry.outcome, entry.consequence, ...entry.skills]
    .flatMap((field) => (field === null ? [] : [field.value.trim()]))
    .filter((value) => value !== "")
    .join(". ");
}

function entryChunk(entry: AccomplishmentLedgerEntry, ordinal: number): ScoredEvidenceChunk {
  return {
    id: entry.id,
    workspaceId: "ledger",
    sourceId: entry.subjectId,
    ordinal,
    lineStart: 0,
    lineEnd: 0,
    checksum: "",
    text: ledgerEntryText(entry),
    rank: 0,
  };
}

/** The entries the CV may use, one per accomplishment (#4026), as retrieval and the check read them. */
export function usableLedgerChunks(
  ledger: Pick<AccomplishmentLedger, "entries">,
  facts: readonly PlacingFact[] = [],
): readonly ScoredEvidenceChunk[] {
  return withoutRepeatedEntries(
    ledger.entries.filter(ledgerEntryUsableOnCv),
    ledgerEntryText,
    facts.length === 0 ? undefined : ledgerPlaces(facts),
  ).map(entryChunk);
}

export async function matchRequirementsToLedger(
  request: MatchLedgerRequest,
): Promise<LedgerRequirementMatch> {
  const eligible = usableLedgerChunks(request.ledger, request.facts);
  const map = await buildRequirementEvidenceMap({
    requirements: request.requirements,
    eligible,
    ...(request.embedder === undefined ? {} : { embedder: request.embedder }),
    ...(request.unavailableReason === undefined
      ? {}
      : { unavailableReason: request.unavailableReason }),
    ...(request.floor === undefined ? {} : { floor: request.floor }),
    ...(request.limit === undefined ? {} : { limit: request.limit }),
    ...(request.signal === undefined ? {} : { signal: request.signal }),
  });
  const ordered =
    request.encoder === undefined
      ? map
      : await rerankRequirementEvidenceMap({
          map,
          requirements: request.requirements,
          eligible,
          encoder: request.encoder,
        });
  return { map: ordered, usableEntryIds: eligible.map(({ id }) => id), eligible };
}
