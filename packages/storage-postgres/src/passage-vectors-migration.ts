import { erasureDefinition, withErasureSteps } from "./erasure-redefinition.js";
import type { PostgresMigration } from "./migrations.js";
import { workspaceActivityMigration } from "./workspace-activity-migration.js";

/**
 * Passage vectors (#4130): what the local embedding model made of each evidence passage, so a run
 * embeds a passage once. A row holds a hash of the text and its vector, both derived from
 * candidate material: it belongs to one workspace, and erasing the record or the organisation
 * removes it. Both erasure functions are redefined from version 69 with the table added, and the
 * foreign key keeps a run that is still ending from writing rows for an erased record.
 */
const table = `
    CREATE TABLE passage_vectors (
      tenant_id TEXT NOT NULL DEFAULT current_setting('draft_loop.tenant_id', true)
        CHECK (tenant_id <> ''),
      workspace_id TEXT NOT NULL,
      model_key TEXT NOT NULL CHECK (model_key ~ '^[0-9a-f]{64}$'),
      text_hash TEXT NOT NULL CHECK (text_hash ~ '^[0-9a-f]{64}$'),
      vector public.vector NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (tenant_id, workspace_id, model_key, text_hash),
      FOREIGN KEY (tenant_id, workspace_id) REFERENCES workspaces (tenant_id, id)
    );
    ALTER TABLE passage_vectors ENABLE ROW LEVEL SECURITY;
    ALTER TABLE passage_vectors FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON passage_vectors
      USING (tenant_id = current_setting('draft_loop.tenant_id', true))
      WITH CHECK (tenant_id = current_setting('draft_loop.tenant_id', true));
`;

const recordErasure = withErasureSteps(
  erasureDefinition(workspaceActivityMigration.sql, "erase_candidate_record"),
  "            ['candidate_knowledge_retrieval_traces', 'workspace_id = $3'],",
  ["            ['passage_vectors', 'workspace_id = $3'],"],
);

const tenantErasure = withErasureSteps(
  erasureDefinition(workspaceActivityMigration.sql, "erase_tenant_remainder"),
  "            'candidate_knowledge_retrieval_traces',",
  ["            'passage_vectors',"],
);

export const passageVectorsMigration: PostgresMigration = {
  version: 72,
  name: "passage vectors",
  sql: `${table}
    DO $migration$
    BEGIN
      ${recordErasure}

      ${tenantErasure}
    END
    $migration$;
  `,
};
