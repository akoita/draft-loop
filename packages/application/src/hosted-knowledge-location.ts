/** The tenant's one candidate knowledge store: knowledge bases belong to the tenant. */
export const hostedKnowledgeStoreId = "knowledge";

/**
 * Where a tenant's knowledge source version's bytes go in the shared bucket. The API and the
 * worker both write sources, so both name the same place.
 */
export function hostedKnowledgeLocation(tenantId: string, versionId: string): string {
  return `tenants/${tenantId}/knowledge/${hostedKnowledgeStoreId}/${versionId}`;
}
