import { StorageValidationError } from "./storage-errors.js";

/**
 * The identity of the embedding model behind a stored vector. It is defined structurally here so
 * storage never depends on the embedding runtime package. `runtime` is recorded for diagnostics
 * and never makes a vector stale.
 */
export interface CandidateKnowledgeVectorEmbeddingIdentity {
  readonly modelId: string;
  readonly revision: string;
  readonly modelFileSha256: string;
  readonly dimensions: number;
  readonly pooling: string;
  readonly runtime: string;
}

const maximumDimensions = 4096;
const maximumIdentityTextLength = 200;
const hexSha256 = /^[0-9a-f]{64}$/u;

const identityKeys = [
  "modelId",
  "revision",
  "modelFileSha256",
  "dimensions",
  "pooling",
  "runtime",
] as const;

function requireText(value: unknown, field: string, maximum = maximumIdentityTextLength): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > maximum) {
    throw new StorageValidationError(`Candidate knowledge vector ${field} is invalid`);
  }
  return value;
}

function requirePlainObject(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new StorageValidationError(`Candidate knowledge vector ${field} is invalid`);
  }
  return value as Record<string, unknown>;
}

function requireExactKeys(
  record: Record<string, unknown>,
  allowed: readonly string[],
  field: string,
): void {
  const unknownKey = Object.keys(record).find((key) => !allowed.includes(key));
  if (unknownKey !== undefined || allowed.some((key) => !(key in record))) {
    throw new StorageValidationError(`Candidate knowledge vector ${field} has unexpected fields`);
  }
}

export function validatedIdentity(value: unknown): CandidateKnowledgeVectorEmbeddingIdentity {
  const record = requirePlainObject(value, "embedding identity");
  requireExactKeys(record, identityKeys, "embedding identity");
  const modelFileSha256 = requireText(record.modelFileSha256, "model file checksum", 64);
  const { dimensions } = record;
  if (
    !hexSha256.test(modelFileSha256) ||
    typeof dimensions !== "number" ||
    !Number.isInteger(dimensions) ||
    dimensions < 1 ||
    dimensions > maximumDimensions
  ) {
    throw new StorageValidationError("Candidate knowledge vector embedding identity is invalid");
  }
  return Object.freeze({
    modelId: requireText(record.modelId, "model id"),
    revision: requireText(record.revision, "model revision"),
    modelFileSha256,
    dimensions,
    pooling: requireText(record.pooling, "pooling"),
    runtime: requireText(record.runtime, "runtime"),
  });
}
