/**
 * The audit-trail building blocks a storage implementation uses to hash and chain its records: canonical serialization, payload and chain checksums, the row
 * mapping, and the chain walk that verification drives.
 */
export {
  type AuditChainSnapshotTarget,
  type AuditChainVerification,
  type AuditChainWalk,
  auditChainEventColumns,
  auditChainPageSize,
  auditChainSnapshotColumns,
  startAuditChainWalk,
} from "./audit-chain-verification.js";
export {
  type AuditEventReadsPort,
  auditEventColumns,
  auditFromRow,
  type LatestAuditEventQuery,
} from "./audit-event-reads.js";
export {
  auditEventChecksum,
  payloadChecksum,
  sensitiveKeyPattern,
  serialize,
} from "./audit-event-write.js";
