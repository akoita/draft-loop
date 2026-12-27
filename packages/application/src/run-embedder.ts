import { homedir } from "node:os";

import {
  createOnnxTextEmbedder,
  EmbeddingModelUnavailableError,
  type SemanticRelevanceFloor,
  type TextEmbedder,
} from "@draft-loop/embeddings";
import type { CandidateKnowledgeVectorEmbeddingIdentity } from "@draft-loop/storage";
import {
  createEmbeddingModelService,
  defaultEmbeddingModelRoot,
  defaultEmbeddingModelTier,
  type EmbeddingModelService,
  type EmbeddingModelTier,
} from "./embedding-model-install.js";

/** Why the installed local embedding model could not be opened. */
export type EmbedderUnavailableReason =
  | "model-absent"
  | "model-corrupt"
  | "unsupported-platform"
  | "runtime-failed";

export type OpenedEmbedder =
  | { readonly ok: true; readonly embedder: TextEmbedder }
  | { readonly ok: false; readonly reason: EmbedderUnavailableReason };

export function embeddingStorageIdentity(
  embedder: TextEmbedder,
): CandidateKnowledgeVectorEmbeddingIdentity {
  const { modelId, revision, modelFileSha256, dimensions, pooling, runtime } = embedder.identity;
  return { modelId, revision, modelFileSha256, dimensions, pooling, runtime };
}

export interface OpenLocalTextEmbedderOptions {
  readonly modelRoot: string;
  readonly tier?: EmbeddingModelTier;
  readonly service?: Pick<EmbeddingModelService, "status">;
  readonly createEmbedder?: (options: {
    readonly modelDirectory: string;
    readonly tier: EmbeddingModelTier;
  }) => Promise<TextEmbedder>;
}

/** Open the installed local embedding model, mapping every failure to a reason. Never throws. */
export async function openLocalTextEmbedder(
  options: OpenLocalTextEmbedderOptions,
): Promise<OpenedEmbedder> {
  const tier = options.tier ?? defaultEmbeddingModelTier;
  const service = options.service ?? createEmbeddingModelService({ modelRoot: options.modelRoot });
  const createEmbedder = options.createEmbedder ?? createOnnxTextEmbedder;
  try {
    const status = await service.status(tier);
    switch (status.state) {
      case "absent":
      case "installing":
        return { ok: false, reason: "model-absent" };
      case "corrupt":
        return { ok: false, reason: "model-corrupt" };
      case "unsupported-platform":
        return { ok: false, reason: "unsupported-platform" };
      case "ready":
        break;
    }
    const embedder = await createEmbedder({ modelDirectory: status.modelDirectory, tier });
    return { ok: true, embedder };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof EmbeddingModelUnavailableError ? "model-corrupt" : "runtime-failed",
    };
  }
}

/** Where a run finds its local embedding model; the injectable parts are for tests. */
export interface RunEmbedderOptions {
  readonly tier?: EmbeddingModelTier;
  readonly modelRoot?: string;
  readonly modelService?: Pick<EmbeddingModelService, "status">;
  readonly createEmbedder?: NonNullable<OpenLocalTextEmbedderOptions["createEmbedder"]>;
  /**
   * Injected `createEmbedder` or `modelService` bypass the process-wide embedder cache so tests
   * stay isolated; set this to exercise the cache with an injected factory.
   */
  readonly shareEmbedder?: boolean;
  /** Overrides the model's calibrated relevance floor. */
  readonly relevanceFloor?: SemanticRelevanceFloor;
}

/**
 * Embedders shared by every run in the process, keyed by resolved model directory and tier. A
 * loaded model is large (about 900 MB for the 311m tier), and a worker starts many runs in one
 * process, so a run never owns or disposes its embedder. Only successful opens are kept: a failed
 * open is forgotten so a later install is picked up by the next run.
 */
const sharedEmbedders = new Map<string, Promise<OpenedEmbedder>>();

export function resetRunEmbedderCacheForTests(): void {
  sharedEmbedders.clear();
}

/** Opens, or reuses, the process-shared embedder for the model directory and tier. */
export async function openRunEmbedder(options: RunEmbedderOptions = {}): Promise<OpenedEmbedder> {
  const tier = options.tier ?? defaultEmbeddingModelTier;
  const modelRoot = options.modelRoot ?? runEmbeddingModelRoot();
  const open = (service?: Pick<EmbeddingModelService, "status">) =>
    openLocalTextEmbedder({
      modelRoot,
      tier,
      ...(service === undefined ? {} : { service }),
      ...(options.createEmbedder === undefined ? {} : { createEmbedder: options.createEmbedder }),
    });
  const injected = options.createEmbedder !== undefined || options.modelService !== undefined;
  if (injected && options.shareEmbedder !== true) {
    return open(options.modelService);
  }
  const service = options.modelService ?? createEmbeddingModelService({ modelRoot });
  let status: Awaited<ReturnType<typeof service.status>>;
  try {
    status = await service.status(tier);
  } catch {
    return open(service);
  }
  // Anything but a ready model is reported by the uncached open, with its reason.
  if (status.state !== "ready") return open({ status: async () => status });
  const key = `${status.modelDirectory}|${tier}`;
  const cached = sharedEmbedders.get(key);
  if (cached !== undefined) return cached;
  const pending = open({ status: async () => status }).then(
    (opened) => {
      if (!opened.ok && sharedEmbedders.get(key) === pending) sharedEmbedders.delete(key);
      return opened;
    },
    (error: unknown) => {
      if (sharedEmbedders.get(key) === pending) sharedEmbedders.delete(key);
      throw error;
    },
  );
  sharedEmbedders.set(key, pending);
  return pending;
}

/** The model root for the current process: the environment override or the platform default. */
function runEmbeddingModelRoot(): string {
  return defaultEmbeddingModelRoot({
    env: process.env,
    platform: process.platform,
    homedir: homedir(),
  });
}
