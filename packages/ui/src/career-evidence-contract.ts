import { t } from "@lingui/core/macro";
/**
 * Path-free bridge contracts for creating the workspace's career-evidence knowledge base
 * automatically and for remembering a declined one-time import of legacy evidence.
 *
 * The renderer never receives the default store's location: the main process owns it and the
 * renderer only ever sees `defaultKnowledgeStoreDestinationLabel`.
 */

/** How the created-base notice names the store's location, instead of a local path. */
export const defaultKnowledgeStoreDestinationLabel = () => t`Redakloop application data`;

export interface KnowledgeEnsureDefaultInput {
  readonly workspaceId: string;
  /**
   * The base's name, as the person typed it. A host that keeps one store for every workspace,
   * such as the hosted service, then makes or reuses a base by that name.
   */
  readonly displayName?: string;
}

/**
 * The default knowledge base, ready to receive sources. `created` is true when this call made the
 * store or the base, so the renderer can say so once.
 */
export interface KnowledgeEnsureDefaultResult {
  readonly storeId: string;
  readonly knowledgeBaseId: string;
  readonly displayName: string;
  readonly created: boolean;
}
