import type { SqlClient } from "./sql-client.js";

/**
 * Rows for the erasure tests, written around the storage as the superuser: a tenant's directory
 * and shared knowledge, and candidate records with a row in every table a record reaches.
 */

const at = "2026-10-24T10:00:00.000Z";
const checksum = "0".repeat(64);

/** Tables that hold a tenant's own rows, not any one record's. */
export const tenantWideTables = new Set([
  "schema_migrations",
  "organisations",
  "organisation_members",
  "member_settings",
  "organisation_plans",
  "organisation_plan_history",
  "credit_balances",
  "credit_ledger",
  "candidate_knowledge_stores",
  "candidate_record_erasures",
  // Deployment-wide, with no tenant or record id: erasure never returns spent money (#2459).
  "spend_pool_entries",
  // Deployment-wide; organisation erasure removes the invite that created the organisation.
  "beta_invites",
  // A tenant's daily model call counters (#2487); organisation erasure removes them.
  "model_call_counts",
  // A tenant's credit pack purchases (#2709); organisation erasure removes them.
  "credit_purchases",
  // Deployment-wide, keyed by the organisation (#2538); organisation erasure removes its row.
  "organisation_activity",
  // Deployment-wide and held before any organisation exists (#2566): no tenant to erase.
  "beta_waitlist",
  // A member's feedback for the operator (#2828): it belongs to the organisation, not a record.
  "feedback_notes",
  // Deployment-wide daily digests of content-free counts (#2916): no tenant or record to erase.
  "quality_digests",
  // The deployment-wide insight ledger keyed by failure mechanism (#2917): no tenant or record.
  "quality_insights",
  // The operator's deployment-wide beta account cap (#2998): one number, no tenant or record.
  "beta_account_cap",
  // Deployment-wide support assistant counts: an opaque member id and a number, swept after a day.
  "support_question_counts",
  // Deployment-wide support assistant spend per day: no tenant, member or record.
  "support_daily_spend",
  // Deployment-wide live voice seconds: an opaque member id and a number, swept after a day.
  "live_voice_seconds",
  // Deployment-wide Check my letter count per day (#3282): a date and a number, no tenant.
  "cover_letter_check_counts",
]);

/**
 * The tenant's directory rows, its knowledge store, a knowledge base no record owns and an
 * idempotency key no record names: what a tenant holds besides its records.
 */
export async function seedTenant(admin: SqlClient, tenant: string): Promise<void> {
  await admin.query("INSERT INTO organisations (id, name) VALUES ($1, $2)", [
    tenant,
    `Fictional organisation ${tenant}`,
  ]);
  await admin.query(
    `INSERT INTO organisation_members (tenant_id, id, email, role, status)
     VALUES ($1, 'member-1', $2, 'owner', 'invited')`,
    [tenant, `member-1@${tenant}.example.test`],
  );
  await admin.query(
    "INSERT INTO member_settings (tenant_id, member_id, screen_language) VALUES ($1, 'member-1', 'fr')",
    [tenant],
  );
  for (const table of ["organisation_plans", "organisation_plan_history"]) {
    await admin.query(
      `INSERT INTO ${table} (tenant_id, plan_id, catalog_version, period_start, assigned_at)
       VALUES ($1, 'pro', 1, '2026-10-01', $2)`,
      [tenant, at],
    );
  }
  await admin.query(
    `INSERT INTO feedback_notes (tenant_id, id, member_id, category, screen, body, sent_at)
     VALUES ($1, 'note-1', 'member-1', 'idea', 'review', 'A fictional note.', $2)`,
    [tenant, at],
  );
  await admin.query("INSERT INTO credit_balances (tenant_id) VALUES ($1)", [tenant]);
  await admin.query(
    `INSERT INTO credit_ledger (tenant_id, kind, amount, bucket, expires_at, period_start, created_at)
     VALUES ($1, 'grant', 30, 'allowance', '2026-11-01', '2026-10-01', $2)`,
    [tenant, at],
  );
  await admin.query(
    `INSERT INTO credit_ledger (tenant_id, kind, amount, bucket, run_id, grant_sequence, estimate_version, period_start, created_at)
     SELECT $1, 'reserve', 2, 'allowance', 'run-credit', sequence, 1, '2026-10-01', $2
       FROM credit_ledger WHERE tenant_id = $1 AND kind = 'grant'`,
    [tenant, at],
  );
  await admin.query(
    "INSERT INTO candidate_knowledge_stores (tenant_id, id, created_at) VALUES ($1, 'knowledge', $2)",
    [tenant, at],
  );
  await admin.query(
    `INSERT INTO candidate_knowledge_bases (tenant_id, id, display_name, description, state, is_default, created_at, updated_at)
     VALUES ($1, 'kb-shared', 'Fictional shared notes', '', 'active', 1, $2, $2)`,
    [tenant, at],
  );
  await admin.query(
    `INSERT INTO candidate_knowledge_sources (tenant_id, id, candidate_knowledge_base_id, kind, display_name, created_at)
     VALUES ($1, 'source-shared', 'kb-shared', 'file', 'fictional-notes.md', $2)`,
    [tenant, at],
  );
  await admin.query(
    `INSERT INTO candidate_knowledge_source_versions (tenant_id, id, source_id, version, parent_version_id, media_type, checksum, size_bytes, created_at)
     VALUES ($1, 'version-shared', 'source-shared', 1, NULL, 'text/markdown', $2, 5, $3)`,
    [tenant, checksum, at],
  );
  await admin.query(
    `INSERT INTO content_screening_results (tenant_id, id, subject_kind, knowledge_base_id, source_id, source_version_id, verdict, signals, screeners, screened_at)
     VALUES ($1, 'screening-shared', 'knowledge-source-version', 'kb-shared', 'source-shared', 'version-shared', 'clear', '{}', '[{"id":"rules","version":"1"}]', $2)`,
    [tenant, at],
  );
  await admin.query(
    `INSERT INTO idempotency_keys (tenant_id, scope, key, fingerprint, expires_at)
     VALUES ($1, 'knowledge-bases', 'key-1', $2, now() + interval '1 day')`,
    [tenant, "b".repeat(64)],
  );
}

/**
 * One candidate record with a row in every table a record reaches, written around the storage
 * as the superuser: history under its history id, an owned knowledge base with two source
 * versions and both indexes, settings, run state, idempotency keys, an assignment and consent.
 */
export async function seedRecord(
  admin: SqlClient,
  tenant: string,
  record: string,
  /** `assigned: false` leaves out the member assignment, as an owner-token record has none. */
  options: { readonly runState?: string; readonly assigned?: boolean } = {},
): Promise<void> {
  const history = `workspace-${record}`;
  const p = `${record}-`;
  const run = `${p}run`;
  const base = `${p}kb`;
  const source = `${p}source`;
  const statements: [string, unknown[]][] = [
    [
      "INSERT INTO workspaces (tenant_id, id, state, created_at, updated_at) VALUES ($1, $2, 'collecting', $3, $3)",
      [tenant, history, at],
    ],
    [
      `INSERT INTO context_snapshots (tenant_id, id, workspace_id, schema_version, created_at, payload_json, payload_checksum)
       VALUES ($1, $2, $3, 1, $4, '{}', $5)`,
      [tenant, `${p}context`, history, at, checksum],
    ],
    [
      `INSERT INTO artifact_versions (tenant_id, id, workspace_id, version, parent_version_id, created_at, payload_json, payload_checksum)
       VALUES ($1, $2, $3, 1, NULL, $4, '{}', $5), ($1, $6, $3, 2, $2, $4, '{}', $5)`,
      [tenant, `${p}artifact-1`, history, at, checksum, `${p}artifact-2`],
    ],
    [
      `INSERT INTO audit_events (tenant_id, id, workspace_id, event_type, entity_type, entity_id, payload_json, payload_checksum, previous_event_checksum, event_checksum, created_at)
       VALUES ($1, $2, $3, 'workspace.saved', 'workspace', $3, '{}', $4, NULL, $4, $5)`,
      [tenant, `${p}audit`, history, checksum, at],
    ],
    [
      `INSERT INTO runs (tenant_id, id, workspace_id, context_snapshot_id, state, round, budget_json, artifact_id, approval, total_cost_usd, started_at, updated_at, payload_json, record_checksum)
       VALUES ($1, $2, $3, $4, 'collecting', 1, '{}', $5, 'pending', 0, $6, $6, '{}', $7)`,
      [tenant, run, history, `${p}context`, `${p}artifact-2`, at, checksum],
    ],
    [
      `INSERT INTO run_snapshots (tenant_id, id, workspace_id, run_id, context_snapshot_id, state, round, budget_json, approval, total_cost_usd, started_at, updated_at, payload_json, record_checksum)
       VALUES ($1, $2, $3, $4, $5, 'collecting', 1, '{}', 'pending', 0, $6, $6, '{}', $7),
              ($1, $8, $3, $4, $5, $9, 1, '{}', 'pending', 0, $6, $6, '{}', $10)`,
      [
        tenant,
        `${p}snapshot-1`,
        history,
        run,
        `${p}context`,
        at,
        checksum,
        `${p}snapshot-2`,
        options.runState ?? "awaiting-review",
        "1".repeat(64),
      ],
    ],
    [
      `INSERT INTO rounds (tenant_id, id, workspace_id, run_id, number, state, started_at, payload_json, record_checksum)
       VALUES ($1, $2, $3, $4, 1, 'completed', $5, '{}', $6)`,
      [tenant, `${p}round`, history, run, at, checksum],
    ],
    [
      `INSERT INTO executions (tenant_id, id, workspace_id, run_id, round_id, context_snapshot_id, artifact_id, attempt, step, status, provider, model_id, input_tokens, output_tokens, total_tokens, started_at, payload_json, record_checksum)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 1, 'author', 'completed', 'scripted', 'scripted-model', 1, 1, 2, $8, '{}', $9)`,
      [
        tenant,
        `${p}execution`,
        history,
        run,
        `${p}round`,
        `${p}context`,
        `${p}artifact-1`,
        at,
        checksum,
      ],
    ],
    [
      `INSERT INTO findings (tenant_id, id, workspace_id, run_id, round_id, execution_id, artifact_id, code, category, severity, message, created_at, payload_json, record_checksum)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'finding', 'evidence', 'warning', 'A fictional finding.', $8, '{}', $9)`,
      [
        tenant,
        `${p}finding`,
        history,
        run,
        `${p}round`,
        `${p}execution`,
        `${p}artifact-1`,
        at,
        checksum,
      ],
    ],
    [
      `INSERT INTO decisions (tenant_id, id, workspace_id, run_id, round_id, artifact_id, type, rationale, actor, created_at, payload_json, record_checksum)
       VALUES ($1, $2, $3, $4, $5, $6, 'approve', 'Fictional approval.', 'owner', $7, '{}', $8)`,
      [tenant, `${p}decision`, history, run, `${p}round`, `${p}artifact-2`, at, checksum],
    ],
    [
      `INSERT INTO exports (tenant_id, id, workspace_id, run_id, artifact_id, format, status, output_path, output_checksum, created_at, payload_json, record_checksum)
       VALUES ($1, $2, $3, $4, $5, 'markdown', 'completed', $6, $7, $8, '{}', $7)`,
      [
        tenant,
        `${p}export`,
        history,
        run,
        `${p}artifact-2`,
        `/tenants/${tenant}/workspaces/${record}/exports/${run}.md`,
        checksum,
        at,
      ],
    ],
    [
      `INSERT INTO opportunity_brief_versions (tenant_id, workspace_id, brief_id, version, schema_version, prior_version, status, created_at, payload_json, payload_checksum)
       VALUES ($1, $2, 'brief-1', 1, 1, NULL, 'draft', $3, '{}', $4), ($1, $2, 'brief-1', 2, 1, 1, 'draft', $3, '{}', $4)`,
      [tenant, history, at, checksum],
    ],
    [
      `INSERT INTO canonical_candidate_profile_versions (tenant_id, workspace_id, profile_id, version, schema_version, parent_version, status, created_at, updated_at, payload_json, payload_checksum)
       VALUES ($1, $2, 'profile-1', 1, 1, NULL, 'draft', $3, $3, '{}', $4)`,
      [tenant, history, at, checksum],
    ],
    [
      `INSERT INTO writing_policy_versions (tenant_id, workspace_id, policy_checksum, version, schema_version, created_at, prior_checksum, payload_json, payload_checksum)
       VALUES ($1, $2, $3, 'v1', 1, $4, NULL, '{}', $3)`,
      [tenant, history, checksum, at],
    ],
    [
      `INSERT INTO applications (tenant_id, workspace_id, application_id, name, job_source_json, created_at, updated_at)
       VALUES ($1, $2, 'application-1', 'Fictional role', '{}', $3, $3)`,
      [tenant, history, at],
    ],
    [
      `INSERT INTO application_run_bindings (tenant_id, workspace_id, run_id, application_id, created_at)
       VALUES ($1, $2, $3, 'application-1', $4)`,
      [tenant, history, run, at],
    ],
    [
      `INSERT INTO application_brief_bindings (tenant_id, workspace_id, brief_id, application_id, created_at)
       VALUES ($1, $2, 'brief-1', 'application-1', $3)`,
      [tenant, history, at],
    ],
    [
      `INSERT INTO application_archives (tenant_id, workspace_id, application_id, archived_at)
       VALUES ($1, $2, 'application-1', $3)`,
      [tenant, history, at],
    ],
    [
      `INSERT INTO application_model_profiles (tenant_id, workspace_id, application_id, model_profiles_json, updated_at)
       VALUES ($1, $2, 'application-1', '{}', $3)`,
      [tenant, history, at],
    ],
    [
      `INSERT INTO default_application_names (tenant_id, workspace_id, name, updated_at)
       VALUES ($1, $2, 'Fictional default', $3)`,
      [tenant, history, at],
    ],
    [
      `INSERT INTO application_chosen_runs (tenant_id, workspace_id, application_id, run_id, chosen_at)
       VALUES ($1, $2, 'application-1', $3, $4)`,
      [tenant, history, run, at],
    ],
    [
      `INSERT INTO application_folders (tenant_id, workspace_id, folder_id, name, name_key, created_at, updated_at)
       VALUES ($1, $2, 'fld_fictional1', 'Fictional folder', 'fictional folder', $3, $3)`,
      [tenant, history, at],
    ],
    [
      `INSERT INTO application_folder_placements (tenant_id, workspace_id, application_id, folder_id, placed_at)
       VALUES ($1, $2, 'application-1', 'fld_fictional1', $3)`,
      [tenant, history, at],
    ],
    [
      `INSERT INTO candidate_knowledge_retrieval_traces (tenant_id, workspace_id, trace_id, schema_version, operation_id, purpose, query_checksum, payload_json, payload_checksum, created_at)
       VALUES ($1, $2, 'trace-1', 1, 'operation-1', 'critic-review', $3, '{}', $3, $4)`,
      [tenant, history, checksum, at],
    ],
    [
      `INSERT INTO workspace_settings (tenant_id, workspace_ref, name, content)
       VALUES ($1, $2, 'workspace.json', $3), ($1, $2, 'writing-policy.md', 'Fictional policy.')`,
      [tenant, `/tenants/${tenant}/workspaces/${record}`, JSON.stringify({ id: history })],
    ],
    [
      `INSERT INTO run_state_entries (tenant_id, key, value)
       VALUES ($1, 'draft-loop:orchestration:run:' || $2, '{}'),
              ($1, 'draft-loop:orchestration:execution:' || $2 || ':execution-1', '{}'),
              ($1, 'draft-loop:orchestration:latest:' || $2 || ':1:author', '"execution-1"')`,
      [tenant, run],
    ],
    [
      `INSERT INTO work_journal_notes (tenant_id, id, workspace_id, status, dedupe_key, project, note, created_at, updated_at)
       VALUES ($1, 'wjn_' || md5($2), $2, 'pending', 'title:fictional|' || $2, 'Fictional', '{}', $3, $3)`,
      [tenant, record, at],
    ],
    [
      `INSERT INTO work_journal_forgotten_keys (tenant_id, dedupe_key, note_id, workspace_id)
       VALUES ($1, 'title:forgotten|' || $2, 'wjn_forgotten1', $2)`,
      [tenant, record],
    ],
    [
      `INSERT INTO work_journal_intake (tenant_id, workspace_id, enabled, changed_at)
       VALUES ($1, $2, true, $3)`,
      [tenant, record, at],
    ],
    [
      `INSERT INTO agent_tokens (tenant_id, id, workspace_id, label, secret_hash, created_at)
       VALUES ($1, 'dlat_' || md5($1 || $2), $2, 'Fictional agent', md5($1 || $2) || md5($2 || $1), $3)`,
      [tenant, record, at],
    ],
    [
      `INSERT INTO career_interview_sessions (tenant_id, id, workspace_id, status, session, created_at, updated_at)
       VALUES ($1, 'cis_' || md5($1 || $2), $2, 'open', '{}', $3, $3)`,
      [tenant, record, at],
    ],
    [
      `INSERT INTO fact_suggestions (tenant_id, id, workspace_id, profile_id, status, dedupe_key, suggestion, created_at)
       VALUES ($1, 'fsg_' || md5($1 || $2), $2, 'profile-1', 'pending', 'fsk1-correct-0123456789abcdef', '{}', $3)`,
      [tenant, record, at],
    ],
    [
      `INSERT INTO accomplishment_ledger_versions (tenant_id, workspace_id, ledger_id, version, profile_id, profile_version, ledger, created_at)
       VALUES ($1, $2, 'ledger-1', 1, 'profile-1', 1, '{}', $3)`,
      [tenant, record, at],
    ],
    [
      `INSERT INTO application_material_drafts (tenant_id, id, workspace_id, application_id, kind, draft, created_at)
       VALUES ($1, 'amd_' || md5($1 || $2), $2, 'application-1', 'cover-letter', '{}', $3)`,
      [tenant, record, at],
    ],
    [
      `INSERT INTO passage_vectors (tenant_id, workspace_id, model_key, text_hash, vector)
       VALUES ($1, $2, $3, $3, '[1,2,3]')`,
      [tenant, history, checksum],
    ],
    [
      `INSERT INTO workspace_activity (tenant_id, workspace_id, kind, actor_kind, run_id)
       VALUES ($1, $2, 'run_started', 'agent', 'run-1')`,
      [tenant, record],
    ],
    [
      `INSERT INTO review_shares (tenant_id, workspace_id, run_id, token, shared_by, audience, copy, copied_at, expires_at)
       VALUES ($1, $2, 'run-1', left(md5($1 || $2) || md5($2 || $1), 43), 'member-1', 'all', '{}', $3, now() + interval '30 days')`,
      [tenant, record, at],
    ],
    [
      `INSERT INTO run_spans (tenant_id, workspace_id, run_id, span_id, name, started_at)
       VALUES ($1, $2, 'run-1', 'span-1', 'invoke_workflow', $3)`,
      [tenant, record, at],
    ],
    [
      `INSERT INTO prepare_call_counts (tenant_id, workspace_id, application_id, calls)
       VALUES ($1, $2, 'application-1', 3)`,
      [tenant, record],
    ],
    [
      `INSERT INTO candidate_record_names (tenant_id, workspace_id, name, updated_at)
       VALUES ($1, $2, 'Fictional search', $3)`,
      [tenant, record, at],
    ],
    [
      `INSERT INTO agent_connection_caps (tenant_id, workspace_id, client_id, monthly_cap_cents, updated_at)
       VALUES ($1, $2, 'fictional-assistant', 500, $3)`,
      [tenant, record, at],
    ],
    [
      `INSERT INTO application_research_briefs (tenant_id, id, workspace_id, application_id, brief, created_at)
       VALUES ($1, 'rbr_' || md5($1 || $2), $2, 'application-1', '{}', $3)`,
      [tenant, record, at],
    ],
    [
      `INSERT INTO idempotency_keys (tenant_id, scope, key, fingerprint, expires_at)
       VALUES ($1, 'runs:' || $2, 'key-1', $3, now() + interval '1 day'),
              ($1, 'exports:' || $2 || ':' || $4, 'key-1', $3, now() + interval '1 day')`,
      [tenant, record, "a".repeat(64), run],
    ],
    ...((options.assigned ?? true)
      ? ([
          [
            `INSERT INTO candidate_record_assignments (tenant_id, workspace_id, member_id)
             VALUES ($1, $2, 'member-1')`,
            [tenant, record],
          ],
        ] as [string, unknown[]][])
      : []),
    [
      `INSERT INTO consent_events (tenant_id, id, workspace_id, kind, action, basis, recorded_by)
       VALUES ($1, $2, $3, 'material-storage', 'granted', 'contract', 'owner'),
              ($1, $4, $3, 'material-storage', 'withdrawn', 'contract', 'owner')`,
      [tenant, `${p}consent-1`, history, `${p}consent-2`],
    ],
    [
      `INSERT INTO candidate_knowledge_bases (tenant_id, id, display_name, description, state, is_default, created_at, updated_at)
       VALUES ($1, $2, 'Fictional notes', '', 'active', 0, $3, $3)`,
      [tenant, base, at],
    ],
    [
      "INSERT INTO knowledge_base_owners (tenant_id, knowledge_base_id, workspace_id) VALUES ($1, $2, $3)",
      [tenant, base, record],
    ],
    [
      `INSERT INTO candidate_knowledge_sources (tenant_id, id, candidate_knowledge_base_id, kind, display_name, created_at)
       VALUES ($1, $2, $3, 'file', 'fictional-cv.md', $4)`,
      [tenant, source, base, at],
    ],
    [
      `INSERT INTO candidate_knowledge_source_versions (tenant_id, id, source_id, version, parent_version_id, media_type, checksum, size_bytes, created_at)
       VALUES ($1, $2, $3, 1, NULL, 'text/markdown', $4, 5, $5), ($1, $6, $3, 2, $2, 'text/markdown', $4, 5, $5)`,
      [tenant, `${p}version-1`, source, checksum, at, `${p}version-2`],
    ],
    [
      `INSERT INTO candidate_knowledge_managed_source_versions (tenant_id, version_id, source_id, blob_location, recorded_at)
       VALUES ($1, $2, $3, $4, $5), ($1, $6, $3, $7, $5)`,
      [
        tenant,
        `${p}version-1`,
        source,
        `tenants/${tenant}/knowledge/knowledge/${p}version-1`,
        at,
        `${p}version-2`,
        `tenants/${tenant}/knowledge/knowledge/${p}version-2`,
      ],
    ],
    [
      `INSERT INTO content_screening_results (tenant_id, id, workspace_id, brief_id, brief_source_id, subject_kind, verdict, signals, screeners, screened_at)
       VALUES ($1, $2, $3, 'brief-1', 'source-1', 'job-source', 'flagged', '{role-change}', '[{"id":"rules","version":"1"}]', $4)`,
      [tenant, `${p}screening-job`, history, at],
    ],
    [
      `INSERT INTO content_screening_results (tenant_id, id, subject_kind, knowledge_base_id, source_id, source_version_id, verdict, signals, screeners, screened_at)
       VALUES ($1, $2, 'knowledge-source-version', $3, $4, $5, 'unscreened', '{screener-unavailable}', '[]', $6)`,
      [tenant, `${p}screening-upload`, base, source, `${p}version-2`, at],
    ],
    [
      `INSERT INTO content_screening_releases (tenant_id, result_id, member_id, reason, released_at)
       VALUES ($1, $2, 'member-1', 'Reviewed by hand.', $3)`,
      [tenant, `${p}screening-job`, at],
    ],
    [
      `INSERT INTO candidate_knowledge_source_evidence_kind_overrides (tenant_id, knowledge_base_id, source_id, sequence, kind, created_at)
       VALUES ($1, $2, $3, 1, 'work-journal', $4)`,
      [tenant, base, source, at],
    ],
    [
      `INSERT INTO candidate_knowledge_source_sensitivity_rule_versions (tenant_id, knowledge_base_id, version, rules_json, checksum, created_at)
       VALUES ($1, $2, 1, '[]', $3, $4)`,
      [tenant, base, checksum, at],
    ],
    [
      `INSERT INTO candidate_knowledge_lexical_indexes (tenant_id, store_id, knowledge_base_id, schema_version, indexer_id, manifest_checksum, scope_json, created_at)
       VALUES ($1, 'knowledge', $2, 1, 'lexical', $3, '{}', $4)`,
      [tenant, base, checksum, at],
    ],
    [
      `INSERT INTO candidate_knowledge_lexical_chunks (tenant_id, store_id, knowledge_base_id, source_id, version_id, chunk_id, ordinal, line_start, line_end, text, metadata_json, tokens)
       VALUES ($1, 'knowledge', $2, $3, $4, 'chunk-1', 0, 1, 1, 'Fictional line.', '{}', ARRAY['fictional', 'line'])`,
      [tenant, base, source, `${p}version-2`],
    ],
    [
      `INSERT INTO candidate_knowledge_vector_indexes (tenant_id, store_id, knowledge_base_id, model_id, model_revision, model_sha256, dimensions, pooling, runtime, lexical_manifest_checksum, created_at)
       VALUES ($1, 'knowledge', $2, 'fictional-embedder', 'r1', $3, 3, 'mean', 'scripted', $3, $4)`,
      [tenant, base, checksum, at],
    ],
    [
      `INSERT INTO candidate_knowledge_vector_chunks (tenant_id, store_id, knowledge_base_id, chunk_id, vector)
       VALUES ($1, 'knowledge', $2, 'chunk-1', '[1,2,3]')`,
      [tenant, base],
    ],
  ];
  for (const [sql, parameters] of statements) await admin.query(sql, parameters);
}
