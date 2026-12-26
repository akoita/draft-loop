import type { RunBudget } from "@draft-loop/orchestrator";
import type { WorkspaceSettingsPort } from "@draft-loop/storage";

/**
 * The most a hosted run may spend, set by the deployment (ADR 0011, D5). A workspace without a
 * cost or duration limit gets the ceiling's, and one whose limit is higher is refused.
 */
export interface RunBudgetCeiling {
  readonly maxRounds: number;
  readonly maxCostUsd: number;
  readonly maxDurationMs: number;
  /**
   * The ceiling this deployment had before (#4121). A workspace whose limit equals it holds a copy
   * the server filled in, not a choice, so it follows the current ceiling instead.
   */
  readonly former?: { readonly maxCostUsd?: number; readonly maxDurationMs?: number };
}

export class RunBudgetCeilingConfigError extends Error {
  override readonly name = "RunBudgetCeilingConfigError";
}

function positive(env: NodeJS.ProcessEnv, name: string, integer: boolean): number {
  const text = env[name] ?? "";
  const value = Number(text);
  if (
    text.trim() === "" ||
    !Number.isFinite(value) ||
    value <= 0 ||
    (integer && !Number.isInteger(value))
  ) {
    throw new RunBudgetCeilingConfigError(
      `${name} must be a positive ${integer ? "whole number" : "number"}.`,
    );
  }
  return value;
}

/**
 * Reads the deployment's ceiling; every value is required, so no hosted run is unbounded. The
 * former limits are optional.
 */
export function readRunBudgetCeiling(env: NodeJS.ProcessEnv): RunBudgetCeiling {
  const formerCost = formerLimit(env, "DRAFT_LOOP_RUN_FORMER_MAX_COST_USD", false);
  const formerDuration = formerLimit(env, "DRAFT_LOOP_RUN_FORMER_MAX_DURATION_MS", true);
  return {
    maxRounds: positive(env, "DRAFT_LOOP_RUN_MAX_ROUNDS", true),
    maxCostUsd: positive(env, "DRAFT_LOOP_RUN_MAX_COST_USD", false),
    maxDurationMs: positive(env, "DRAFT_LOOP_RUN_MAX_DURATION_MS", true),
    ...(formerCost === undefined && formerDuration === undefined
      ? {}
      : {
          former: {
            ...(formerCost === undefined ? {} : { maxCostUsd: formerCost }),
            ...(formerDuration === undefined ? {} : { maxDurationMs: formerDuration }),
          },
        }),
  };
}

function formerLimit(env: NodeJS.ProcessEnv, name: string, integer: boolean): number | undefined {
  return (env[name] ?? "").trim() === "" ? undefined : positive(env, name, integer);
}

export interface RunBudgetCeilingViolation {
  readonly limit: "maxRounds" | "maxCostUsd" | "maxDurationMs";
  readonly ceiling: number;
}

/**
 * The first limit of `budget` that the ceiling does not allow. A missing cost or duration limit is
 * unbounded, so it is a violation too; {@link withRunBudgetDefaults} fills them before a run.
 */
export function runBudgetCeilingViolation(
  budget: RunBudget,
  ceiling: RunBudgetCeiling,
): RunBudgetCeilingViolation | undefined {
  if (budget.maxRounds > ceiling.maxRounds)
    return { limit: "maxRounds", ceiling: ceiling.maxRounds };
  if (budget.maxCostUsd === undefined || budget.maxCostUsd > ceiling.maxCostUsd) {
    return { limit: "maxCostUsd", ceiling: ceiling.maxCostUsd };
  }
  if (budget.maxDurationMs === undefined || budget.maxDurationMs > ceiling.maxDurationMs) {
    return { limit: "maxDurationMs", ceiling: ceiling.maxDurationMs };
  }
  return undefined;
}

/** A plain sentence for a refusal; it names the limit and the ceiling, never other settings. */
export function runBudgetCeilingMessage(violation: RunBudgetCeilingViolation): string {
  const ceiling =
    violation.limit === "maxCostUsd"
      ? `US$${violation.ceiling}`
      : violation.limit === "maxDurationMs"
        ? `${violation.ceiling} ms`
        : `${violation.ceiling} rounds`;
  return `The workspace's ${violation.limit} is above this deployment's limit of ${ceiling} per run.`;
}

/**
 * Workspace settings whose configuration gets the ceiling's cost and duration limits where it has
 * none, so a hosted run is never unbounded. A later save keeps the filled limits, so a stored limit
 * equal to the deployment's former ceiling reads as the current one. Only reads change. Other
 * documents and malformed text pass through.
 */
export function withRunBudgetDefaults(
  port: WorkspaceSettingsPort,
  ceiling: RunBudgetCeiling,
): WorkspaceSettingsPort {
  return {
    ...port,
    read: async (workspace, name) => {
      const text = await port.read(workspace, name);
      if (name !== "workspace.json" || text === undefined) return text;
      let config: unknown;
      try {
        config = JSON.parse(text);
      } catch {
        return text;
      }
      if (typeof config !== "object" || config === null || Array.isArray(config)) return text;
      const record = config as Record<string, unknown>;
      const { former } = ceiling;
      const maxCostUsd =
        record.maxCostUsd === undefined || record.maxCostUsd === former?.maxCostUsd
          ? ceiling.maxCostUsd
          : record.maxCostUsd;
      const maxDurationMs =
        record.maxDurationMs === undefined || record.maxDurationMs === former?.maxDurationMs
          ? ceiling.maxDurationMs
          : record.maxDurationMs;
      if (record.maxCostUsd === maxCostUsd && record.maxDurationMs === maxDurationMs) return text;
      return `${JSON.stringify(
        {
          ...record,
          maxCostUsd,
          maxDurationMs,
        },
        null,
        2,
      )}\n`;
    },
  };
}
