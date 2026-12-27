import { AsyncLocalStorage } from "node:async_hooks";
import type { CandidateKnowledgeRunStore } from "@draft-loop/storage/run-knowledge-store";

/** Opens the candidate knowledge store a workspace's selection names by its store reference. */
export type KnowledgeStoreOpener = (storeRoot: string) => Promise<CandidateKnowledgeRunStore>;

let defaultOpener: KnowledgeStoreOpener | undefined;

/** Sets the knowledge store of a process that serves one place only, such as a test. */
export function setDefaultKnowledgeStoreOpener(opener: KnowledgeStoreOpener): void {
  defaultOpener = opener;
}

const activeOpener = new AsyncLocalStorage<KnowledgeStoreOpener>();

/**
 * Opens a store for the driver call in progress. The driver wraps each call in
 * `withKnowledgeStoreOpener`, as it does for settings, and the run's selection, retrieval and
 * sensitivity reads all go through it.
 */
export async function openKnowledgeStore(storeRoot: string): Promise<CandidateKnowledgeRunStore> {
  const opener = activeOpener.getStore() ?? defaultOpener;
  if (opener === undefined) throw new Error("No candidate knowledge store is configured.");
  return opener(storeRoot);
}

export function withKnowledgeStoreOpener<Result>(
  opener: KnowledgeStoreOpener,
  action: () => Promise<Result>,
): Promise<Result> {
  return activeOpener.run(opener, action);
}
