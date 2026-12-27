import type { CandidateKnowledgeRunStore } from "@draft-loop/storage/run-knowledge-store";
import type { KnowledgeStoreOpener } from "./knowledge-store-opener.js";

export function requireText(value: string, label: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} is required.`);
  }
  return value.trim();
}

/** Runs one operation on an opened store and closes it, keeping the operation's own failure. */
export async function useKnowledgeStore<T>(
  open: KnowledgeStoreOpener,
  storeRoot: string,
  operation: (store: CandidateKnowledgeRunStore) => Promise<T>,
): Promise<T> {
  const store = await open(storeRoot);
  let result: T;
  try {
    result = await operation(store);
  } catch (error) {
    await store.close().catch(() => undefined);
    throw error;
  }
  await store.close();
  return result;
}
