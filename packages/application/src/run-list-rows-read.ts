import { resolve } from "node:path";
import { type ModelProfileEffort, modelProfileEfforts } from "@draft-loop/domain/model-profile";
import type { RunListFields, RunListFieldsPort } from "@draft-loop/storage/run-list-fields";

import { storageFactory } from "./local-storage-factory.js";
import type { RunModelIdentity, RunModels } from "./run-models-read.js";

/** The runs whose list rows to read, in one workspace. */
export interface RunListRowsCommand {
  readonly root: string;
  readonly runIds: readonly string[];
}

/** One run as a run list shows it, read without loading the run. */
export interface RunListRow {
  readonly runId: string;
  readonly state: string;
  readonly round: number;
  readonly startedAt: string;
  readonly scoreVector: RunListFields["scoreVector"];
  /** The recorded models, or `undefined` when the run's context is missing or unreadable. */
  readonly models: RunModels | undefined;
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const efforts: ReadonlySet<string> = new Set(modelProfileEfforts);

function identity(value: unknown): RunModelIdentity | undefined {
  const side = record(value);
  if (typeof side?.company !== "string" || typeof side.modelId !== "string") return undefined;
  const effort = record(record(side.profile)?.runtime)?.effort;
  const model = { company: side.company, modelId: side.modelId };
  return typeof effort === "string" && efforts.has(effort)
    ? { ...model, effort: effort as ModelProfileEffort }
    : model;
}

/** The author and critic of a recorded model configuration, when both are readable. */
export function runListModels(
  configuration: RunListFields["modelConfiguration"],
): RunModels | undefined {
  const pair = record(configuration);
  const author = identity(pair?.author);
  const critic = identity(pair?.critic);
  return author === undefined || critic === undefined ? undefined : { author, critic };
}

/**
 * The list rows of the named runs, read in one store call. Resolves to `undefined` when the
 * store cannot read them this way, so the caller reads each run whole instead; a run the store
 * does not hold is left out.
 */
export async function readRunListRows(
  command: RunListRowsCommand,
): Promise<readonly RunListRow[] | undefined> {
  const root = resolve(command.root);
  const factory = storageFactory();
  if (factory.hasHistory !== undefined && !(await factory.hasHistory(root))) return [];
  const storage = (await factory.open(root)) as Awaited<ReturnType<typeof factory.open>> &
    Partial<RunListFieldsPort>;
  try {
    if (storage.readRunListFields === undefined) return undefined;
    const fields = await storage.readRunListFields(command.runIds);
    return fields.map(({ modelConfiguration, ...row }) => ({
      ...row,
      models: runListModels(modelConfiguration),
    }));
  } finally {
    await storage.close();
  }
}
