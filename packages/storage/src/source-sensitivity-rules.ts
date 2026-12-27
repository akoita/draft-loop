import { createHash } from "node:crypto";
import type { SourceSensitivityRule } from "@draft-loop/domain/source-sensitivity";
import { sourceSensitivityRuleListSchema } from "@draft-loop/schemas/source-sensitivity";
import { StorageValidationError } from "./storage-errors.js";

/** One immutable version of a knowledge base's sensitivity rule list. */
export interface SourceSensitivityRuleVersionRecord {
  readonly knowledgeBaseId: string;
  readonly version: number;
  readonly rules: readonly SourceSensitivityRule[];
  readonly checksum: string;
  readonly createdAt: string;
}

export interface SourceSensitivityRuleAppendInput {
  /** Validated with the shared rule-list schema; an empty list is a valid explicit "no rules" version. */
  readonly rules: unknown;
  readonly createdAt: string;
}

/**
 * A knowledge base with no stored version has no rules, so every section is
 * `normal`. Versions are contiguous from 1 and never rewritten.
 */
export interface SourceSensitivityRuleStoragePort {
  readonly appendCandidateKnowledgeSourceSensitivityRules: (
    knowledgeBaseId: string,
    input: SourceSensitivityRuleAppendInput,
  ) => Promise<SourceSensitivityRuleVersionRecord>;
  /** The latest version, or `undefined` when the knowledge base has none. */
  readonly getCandidateKnowledgeSourceSensitivityRules: (
    knowledgeBaseId: string,
  ) => Promise<SourceSensitivityRuleVersionRecord | undefined>;
}

const corruptMessage = "The stored candidate knowledge source sensitivity rules are invalid.";

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, child]) => [key, canonicalize(child)]),
  );
}

function checksumOf(rulesJson: string): string {
  return createHash("sha256").update(rulesJson, "utf8").digest("hex");
}

function requireKnowledgeBaseId(value: string): string {
  const id = value.trim();
  if (id.length === 0) {
    throw new StorageValidationError("candidate knowledge base id must not be empty");
  }
  return id;
}

function requireTimestamp(value: string): string {
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
    Number.isNaN(Date.parse(value))
  ) {
    throw new StorageValidationError(
      "candidate knowledge source sensitivity rules createdAt must be a valid ISO timestamp",
    );
  }
  return value;
}

/** Reads a stored version back, failing closed when its JSON, checksum or rules do not hold. */
export function sourceSensitivityRuleVersionFromRow(
  row: Record<string, unknown>,
): SourceSensitivityRuleVersionRecord {
  const { knowledge_base_id: knowledgeBaseId, version, created_at: createdAt } = row;
  const { rules_json: rulesJson, checksum } = row;
  if (
    typeof knowledgeBaseId !== "string" ||
    typeof version !== "number" ||
    !Number.isInteger(version) ||
    version < 1 ||
    typeof createdAt !== "string" ||
    typeof rulesJson !== "string" ||
    typeof checksum !== "string" ||
    checksum !== checksumOf(rulesJson)
  ) {
    throw new StorageValidationError(corruptMessage);
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rulesJson);
  } catch {
    throw new StorageValidationError(corruptMessage);
  }
  const parsed = sourceSensitivityRuleListSchema.safeParse(parsedJson);
  if (!parsed.success || JSON.stringify(canonicalize(parsed.data)) !== rulesJson) {
    throw new StorageValidationError(corruptMessage);
  }
  return Object.freeze({
    knowledgeBaseId,
    version,
    rules: Object.freeze(parsed.data.rules),
    checksum,
    createdAt,
  });
}

export const sourceSensitivityRuleColumns =
  "knowledge_base_id, version, rules_json, checksum, created_at";

export interface PreparedSourceSensitivityRulesAppend {
  readonly knowledgeBaseId: string;
  readonly rulesJson: string;
  readonly checksum: string;
  readonly createdAt: string;
}

/** Validates and canonicalizes a new version, so every store hashes the same rules the same way. */
export function prepareSourceSensitivityRulesAppend(
  knowledgeBaseIdInput: string,
  input: SourceSensitivityRuleAppendInput,
): PreparedSourceSensitivityRulesAppend {
  const knowledgeBaseId = requireKnowledgeBaseId(knowledgeBaseIdInput);
  const parsed = sourceSensitivityRuleListSchema.safeParse(input.rules);
  if (!parsed.success) {
    throw new StorageValidationError("candidate knowledge source sensitivity rules are invalid");
  }
  const createdAt = requireTimestamp(input.createdAt);
  const rulesJson = JSON.stringify(canonicalize(parsed.data));
  return { knowledgeBaseId, rulesJson, checksum: checksumOf(rulesJson), createdAt };
}

/** Refuses a version older than the latest one: versions only move forward in time. */
export function requireSourceSensitivityRulesChronology(
  createdAt: string,
  latestCreatedAt: string | undefined,
): void {
  if (latestCreatedAt !== undefined && Date.parse(createdAt) < Date.parse(latestCreatedAt)) {
    throw new StorageValidationError(
      "candidate knowledge source sensitivity rules createdAt must not move backwards",
    );
  }
}
