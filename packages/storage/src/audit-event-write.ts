import { createHash } from "node:crypto";
import { auditFromRow } from "./audit-event-reads.js";
import type { AuditEvent, AuditEventInput } from "./ports/history.js";
import {
  StorageConflictError,
  StorageSecurityError,
  StorageValidationError,
} from "./storage-errors.js";

/**
 * Canonical payload hashing and the append-only, checksum-chained audit insert. Kept apart from the
 * storage class so a feature store can append its audit event inside its own transaction, against
 * the same database, with the same chain.
 */

type JsonValue = AuditEvent["payload"];

export const sensitiveKeyPattern =
  /(?:api(?:[-_ ]?key)|(?:api|access|refresh|provider|auth)[-_ ]?token|(?:^|[-_.])token$|secret|password|credential|authorization)/iu;
const hiddenContentKeyPattern =
  /(?:^|[-_.])(?:prompt|response|raw[-_ ]?response|chain[-_ ]?of[-_ ]?thought|reasoning)(?:$|[-_ ])/iu;

export function checksum(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function canonicalize(value: JsonValue): JsonValue {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => [key, canonicalize(child)]),
  );
}

export function serialize(value: JsonValue): string {
  return JSON.stringify(canonicalize(value));
}

export function assertSafePayload(value: JsonValue): void {
  if (Array.isArray(value)) {
    value.forEach(assertSafePayload);
    return;
  }
  if (typeof value !== "object" || value === null) {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (sensitiveKeyPattern.test(key)) {
      throw new StorageSecurityError(`Sensitive field ${key} is not persisted.`);
    }
    if (hiddenContentKeyPattern.test(key)) {
      throw new StorageSecurityError(`Raw model content field ${key} is not persisted.`);
    }
    assertSafePayload(child);
  }
}

export function payloadChecksum(payload: JsonValue): string {
  assertSafePayload(payload);
  return checksum(serialize(payload));
}

/** The fields the chain hashes: the event as stored, with its payload by checksum only. */
export interface AuditEventChecksumFields {
  readonly createdAt: string;
  readonly entityId: string;
  readonly entityType: string;
  readonly eventType: string;
  readonly id: string;
  readonly payloadChecksum: string;
  readonly previousEventChecksum: string | null;
  readonly workspaceId: string;
}

export function auditEventChecksum(fields: AuditEventChecksumFields): string {
  return checksum(serialize({ ...fields }));
}
