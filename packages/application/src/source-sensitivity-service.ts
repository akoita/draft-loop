import { randomUUID } from "node:crypto";
import {
  normalizeHeadingText,
  type SourceSensitivityRule,
  type SourceSensitivityRuleMatch,
  type SourceSensitivityTier,
  sourceSensitivityTiers,
} from "@draft-loop/domain/source-sensitivity";
import { sourceSensitivityRuleListSchema } from "@draft-loop/schemas/source-sensitivity";
import type { CandidateKnowledgeStoreHandle } from "@draft-loop/storage/knowledge-store";
import { CliUserError } from "./cli-user-error.js";
import { openKnowledgeStore } from "./knowledge-store-opener.js";

/**
 * Reads and edits a knowledge base's sensitivity rules. Rules are stored as immutable versions;
 * every edit appends a new version. Enforcement is not here: a run classifies each source's text
 * with `classifySourceSections` before a request is built.
 */

export type {
  SourceSensitivityRule,
  SourceSensitivityRuleMatch,
  SourceSensitivityTier,
} from "@draft-loop/domain/source-sensitivity";
export { sourceSensitivityTiers } from "@draft-loop/domain/source-sensitivity";

export interface SourceSensitivityRulesView {
  readonly knowledgeBaseId: string;
  /** Current rule-list version; 0 when the knowledge base has never had rules saved. */
  readonly version: number;
  readonly checksum: string | null;
  readonly createdAt: string | null;
  readonly rules: readonly SourceSensitivityRule[];
}

export interface SourceSensitivityRuleInput {
  readonly tier: SourceSensitivityTier;
  readonly match: SourceSensitivityRuleMatch;
}

interface StoreCommand {
  readonly storeRoot: string;
  readonly knowledgeBaseId: string;
}

export interface AddSourceSensitivityRuleCommand extends StoreCommand {
  readonly rule: SourceSensitivityRuleInput;
  /** Optional safe identifier; generated when absent. */
  readonly id?: string;
}

export interface RemoveSourceSensitivityRuleCommand extends StoreCommand {
  readonly ruleId: string;
}

export interface SourceSensitivityService {
  readonly listSensitivityRules: (command: StoreCommand) => Promise<SourceSensitivityRulesView>;
  readonly addSensitivityRule: (
    command: AddSourceSensitivityRuleCommand,
  ) => Promise<SourceSensitivityRulesView>;
  readonly removeSensitivityRule: (
    command: RemoveSourceSensitivityRuleCommand,
  ) => Promise<SourceSensitivityRulesView>;
}

export interface SourceSensitivityServiceDependencies {
  readonly open?: (storeRoot: string) => Promise<CandidateKnowledgeStoreHandle>;
  readonly now?: () => string;
  readonly generateId?: () => string;
}

function requireText(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new CliUserError(`${label} is required.`);
  }
  return value.trim();
}

function matchKey(match: SourceSensitivityRuleMatch): string {
  return match.kind === "heading-contains"
    ? JSON.stringify(["heading-contains", normalizeHeadingText(match.text)])
    : JSON.stringify(["heading-path", match.path.map(normalizeHeadingText)]);
}

function ruleKey(rule: {
  readonly tier: SourceSensitivityTier;
  readonly match: SourceSensitivityRuleMatch;
}): string {
  return JSON.stringify([rule.tier, matchKey(rule.match)]);
}

function describeMatch(match: SourceSensitivityRuleMatch): string {
  return match.kind === "heading-contains"
    ? `heading contains "${match.text}"`
    : `heading path ${match.path.join(" > ")}`;
}

function validatedRules(rules: readonly SourceSensitivityRule[]): SourceSensitivityRule[] {
  const parsed = sourceSensitivityRuleListSchema.safeParse({ rules });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.filter((part) => typeof part !== "number").join(".") ?? "";
    throw new CliUserError(
      `The sensitivity rules are not valid${where === "" ? "" : ` (${where})`}: ${issue?.message ?? "invalid"}.`,
    );
  }
  return [...parsed.data.rules];
}

async function useHandle<T>(
  acquire: () => Promise<CandidateKnowledgeStoreHandle>,
  operation: (handle: CandidateKnowledgeStoreHandle) => Promise<T>,
): Promise<T> {
  const handle = await acquire();
  try {
    return await operation(handle);
  } finally {
    try {
      await handle.close();
    } catch {
      // The operation outcome is more useful than a close failure.
    }
  }
}

async function requireKnowledgeBase(
  handle: CandidateKnowledgeStoreHandle,
  knowledgeBaseId: string,
): Promise<void> {
  if ((await handle.getCandidateKnowledgeBase(knowledgeBaseId)) === undefined) {
    throw new CliUserError(`Knowledge base ${knowledgeBaseId} was not found in this store.`);
  }
}

export function createSourceSensitivityService(
  dependencies: SourceSensitivityServiceDependencies = {},
): SourceSensitivityService {
  const open = dependencies.open ?? openKnowledgeStore;
  const now = dependencies.now ?? (() => new Date().toISOString());
  const generateId = dependencies.generateId ?? (() => `rule-${randomUUID().slice(0, 8)}`);

  const readView = async (
    handle: CandidateKnowledgeStoreHandle,
    knowledgeBaseId: string,
  ): Promise<SourceSensitivityRulesView> => {
    await requireKnowledgeBase(handle, knowledgeBaseId);
    const current = await handle.getCandidateKnowledgeSourceSensitivityRules(knowledgeBaseId);
    return current === undefined
      ? { knowledgeBaseId, version: 0, checksum: null, createdAt: null, rules: [] }
      : {
          knowledgeBaseId,
          version: current.version,
          checksum: current.checksum,
          createdAt: current.createdAt,
          rules: current.rules,
        };
  };

  /** Saves a new rule-list version inside the store's writer lease so concurrent edits cannot lose rules. */
  const edit = (
    command: StoreCommand,
    change: (current: SourceSensitivityRulesView) => readonly SourceSensitivityRule[],
  ): Promise<SourceSensitivityRulesView> => {
    const storeRoot = requireText(command.storeRoot, "The knowledge store root");
    const knowledgeBaseId = requireText(command.knowledgeBaseId, "The knowledge base id");
    return useHandle(
      () => open(storeRoot),
      async (handle) => {
        const run = async (): Promise<SourceSensitivityRulesView> => {
          const current = await readView(handle, knowledgeBaseId);
          const rules = validatedRules(change(current));
          const requested = Date.parse(now());
          const latest =
            current.createdAt === null ? Number.NEGATIVE_INFINITY : Date.parse(current.createdAt);
          const createdAt = new Date(Math.max(requested, latest)).toISOString();
          const saved = await handle.appendCandidateKnowledgeSourceSensitivityRules(
            knowledgeBaseId,
            { rules: { rules }, createdAt },
          );
          return {
            knowledgeBaseId,
            version: saved.version,
            checksum: saved.checksum,
            createdAt: saved.createdAt,
            rules: saved.rules,
          };
        };
        return typeof handle.withWriterLease === "function"
          ? handle.withWriterLease("ckb-sensitivity-rules-edit", run)
          : run();
      },
    );
  };

  const uniqueId = (rules: readonly SourceSensitivityRule[]): string => {
    const taken = new Set(rules.map((rule) => rule.id));
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const candidate = generateId();
      if (!taken.has(candidate)) return candidate;
    }
    throw new CliUserError("Could not generate a unique rule id; pass one explicitly.");
  };

  return {
    listSensitivityRules: async (command) => {
      const storeRoot = requireText(command.storeRoot, "The knowledge store root");
      const knowledgeBaseId = requireText(command.knowledgeBaseId, "The knowledge base id");
      return useHandle(
        () => open(storeRoot),
        (handle) => readView(handle, knowledgeBaseId),
      );
    },

    addSensitivityRule: async (command) => {
      if (!sourceSensitivityTiers.includes(command.rule.tier)) {
        throw new CliUserError(`Tier must be one of: ${sourceSensitivityTiers.join(", ")}.`);
      }
      return edit(command, (current) => {
        const id = command.id === undefined ? uniqueId(current.rules) : command.id.trim();
        if (current.rules.some((rule) => rule.id === id)) {
          throw new CliUserError(`A sensitivity rule with id ${id} already exists.`);
        }
        const rule: SourceSensitivityRule = {
          id,
          tier: command.rule.tier,
          match: command.rule.match,
        };
        const [valid] = validatedRules([rule]);
        const existing = current.rules.find((item) => ruleKey(item) === ruleKey(valid ?? rule));
        if (existing !== undefined) {
          throw new CliUserError(
            `An equivalent ${existing.tier} rule (${describeMatch(existing.match)}) already exists as ${existing.id}.`,
          );
        }
        return [...current.rules, valid ?? rule];
      });
    },

    removeSensitivityRule: async (command) => {
      const ruleId = requireText(command.ruleId, "The rule id");
      return edit(command, (current) => {
        if (!current.rules.some((rule) => rule.id === ruleId)) {
          throw new CliUserError(
            `No sensitivity rule with id ${ruleId} exists in this knowledge base.`,
          );
        }
        return current.rules.filter((rule) => rule.id !== ruleId);
      });
    },
  };
}
