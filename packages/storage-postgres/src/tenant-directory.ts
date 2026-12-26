import { randomUUID } from "node:crypto";
import type { FeedbackStore } from "@draft-loop/storage/feedback";
import type { MemberSettingsStore } from "@draft-loop/storage/member-settings";
import {
  type CreatedOrganisation,
  type MemberRecord,
  type MemberRole,
  normalizeMemberEmail,
  type OrganisationRecord,
  requireManagerAuthority,
  requireMemberRole,
  requireOrganisationId,
  requireOrganisationName,
  type SignedInMember,
  type SignInIdentity,
  type TenantDirectory,
  TenantDirectoryError,
  verifiedSignInEmail,
} from "@draft-loop/storage/tenant-directory";
import { type BetaInvites, createBetaInvites } from "./beta-invites.js";
import { type BetaWaitlist, createBetaWaitlist } from "./beta-waitlist.js";
import {
  type CoverLetterCheckCounts,
  createCoverLetterCheckCounts,
} from "./cover-letter-checks.js";
import { createPostgresFeedback } from "./feedback-notes.js";
import { createLiveVoiceUsage, type LiveVoiceUsage } from "./live-voice-usage.js";
import { createPostgresMemberSettings } from "./member-settings.js";
import { createOrganisationActivity, type OrganisationActivity } from "./organisation-activity.js";
import type { PostgresSchemaOptions } from "./postgres-storage.js";
import { deleteExpiredReviewShares } from "./review-shares.js";
import { createSqlClient, type SqlClient, type SqlExecutor, type SqlRow } from "./sql-client.js";
import { createSupportUsage, type SupportUsage } from "./support-usage.js";
import { tenantDirectoryMigration } from "./tenant-directory-migration.js";
import { createUsageFunnelReads, type UsageFunnelReads } from "./usage-funnel-reads.js";

/** The tenant directory on Postgres, with the pool it opened and its members' settings. */
export interface PostgresTenantDirectory extends TenantDirectory {
  organisationName(organisationId: string): Promise<string | undefined>;
  readonly memberSettings: MemberSettingsStore;
  /** The public beta's invite codes (#2501). */
  readonly betaInvites: BetaInvites;
  readonly betaWaitlist: BetaWaitlist;
  /** Members' feedback notes for the operator (#2828). */
  readonly feedback: FeedbackStore;
  /** When each organisation was last active, for the beta's retention (#2538). */
  readonly organisationActivity: OrganisationActivity;
  /** The operator's content-free usage funnel reads (#2834). */
  readonly usageFunnel: UsageFunnelReads;
  /** The support assistant's daily questions and spend, shared by every API instance. */
  readonly supportUsage: SupportUsage;
  readonly liveVoiceUsage: LiveVoiceUsage;
  /** Check my letter's daily count for the quality digest (#3282): a date and a number. */
  readonly coverLetterChecks: CoverLetterCheckCounts;
  /** Deletes every organisation's shared reviews past their date; resolves how many went. */
  readonly deleteExpiredReviewShares: () => Promise<number>;
  readonly close: () => Promise<void>;
}

const memberColumns = "tenant_id, id, email, role, status, invited_at, activated_at, updated_at";

function timestamp(value: unknown): string {
  return (value instanceof Date ? value : new Date(String(value))).toISOString();
}

function memberRecord(row: SqlRow): MemberRecord {
  const record = {
    organisationId: String(row.tenant_id),
    memberId: String(row.id),
    email: String(row.email),
    role: requireMemberRole(String(row.role)),
    status: row.status === "active" ? ("active" as const) : ("invited" as const),
    invitedAt: timestamp(row.invited_at),
    updatedAt: timestamp(row.updated_at),
  };
  return row.activated_at === null || row.activated_at === undefined
    ? record
    : { ...record, activatedAt: timestamp(row.activated_at) };
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "23505";
}

function memberNotFound(): TenantDirectoryError {
  return new TenantDirectoryError("member_not_found", "The organisation has no such member.");
}

/**
 * Runs `work` as the organisation's tenant, after locking the organisation's row so membership
 * changes in one organisation apply one at a time and the owner check sees every owner.
 */
async function withOrganisation<Result>(
  client: SqlClient,
  organisationId: string,
  work: (executor: SqlExecutor) => Promise<Result>,
  lock = true,
): Promise<Result> {
  const tenantId = requireOrganisationId(organisationId);
  return client.transaction(async (executor) => {
    await executor.query("SELECT set_config('draft_loop.tenant_id', $1, true)", [tenantId]);
    const found = await executor.query(
      `SELECT 1 FROM organisations WHERE id = $1${lock ? " FOR UPDATE" : ""}`,
      [tenantId],
    );
    if (found.length === 0) {
      throw new TenantDirectoryError("organisation_not_found", "No such organisation.");
    }
    return work(executor);
  });
}

async function lockedMember(executor: SqlExecutor, memberId: string): Promise<MemberRecord> {
  const [row] = await executor.query(
    `SELECT ${memberColumns} FROM organisation_members WHERE id = $1 FOR UPDATE`,
    [memberId],
  );
  if (row === undefined) throw memberNotFound();
  return memberRecord(row);
}

/** Refuses a change that takes away the organisation's last owner, active or invited. */
async function requireAnotherOwner(executor: SqlExecutor, member: MemberRecord): Promise<void> {
  if (member.role !== "owner") return;
  const [row] = await executor.query(
    "SELECT count(*) AS owners FROM organisation_members WHERE role = 'owner' AND id <> $1",
    [member.memberId],
  );
  if (Number(row?.owners ?? 0) === 0) {
    throw new TenantDirectoryError("last_owner", "An organisation must keep at least one owner.");
  }
}

/**
 * Fails closed unless row-level security binds this connection: not a superuser, not a
 * BYPASSRLS role and not the directory's owner, whose policy reaches every tenant's members.
 */
async function requireDirectoryRuntimeRole(client: SqlClient): Promise<void> {
  const [role] = await client.query(
    `SELECT r.rolsuper, r.rolbypassrls,
            pg_has_role(current_user, t.tableowner, 'MEMBER') AS owns_directory
     FROM pg_roles r
     LEFT JOIN pg_tables t ON t.schemaname = current_schema() AND t.tablename = 'organisation_members'
     WHERE r.rolname = current_user`,
  );
  if (
    role === undefined ||
    role.rolsuper !== false ||
    role.rolbypassrls !== false ||
    role.owns_directory !== false
  ) {
    throw new Error("The tenant directory must run as a role that row-level security applies to");
  }
  const [migrated] = await client.query("SELECT max(version) AS version FROM schema_migrations");
  if (Number(migrated?.version) < tenantDirectoryMigration.version) {
    throw new Error("Postgres storage schema is not migrated to the tenant directory");
  }
}

/**
 * Opens the organisations and members directory as the runtime role (ADR 0011, D6). Member
 * changes run as the organisation's tenant under row-level security; only `resolveSignIn`
 * looks across tenants, through the migration's `resolve_member_sign_in` function.
 */
export async function createPostgresTenantDirectory(
  options: PostgresSchemaOptions,
): Promise<PostgresTenantDirectory> {
  const client = createSqlClient({ ...options, maxConnections: options.maxConnections ?? 4 });
  try {
    await requireDirectoryRuntimeRole(client);
  } catch (error) {
    await client.close();
    throw error;
  }

  const insertMember = async (
    executor: SqlExecutor,
    email: string,
    role: MemberRole,
    maxMembers?: number,
  ): Promise<MemberRecord> => {
    const existing = await executor.query("SELECT 1 FROM organisation_members WHERE email = $1", [
      email,
    ]);
    if (existing.length > 0) {
      throw new TenantDirectoryError(
        "member_exists",
        "That email is already invited to, or a member of, the organisation.",
      );
    }
    if (maxMembers !== undefined) {
      const [counted] = await executor.query(
        "SELECT count(*) AS members FROM organisation_members",
      );
      if (Number(counted?.members ?? 0) >= maxMembers) {
        throw new TenantDirectoryError(
          "member_limit_reached",
          "The organisation already has as many members as its plan allows.",
        );
      }
    }
    const [row] = await executor.query(
      `INSERT INTO organisation_members (id, email, role, status)
       VALUES ($1, $2, $3, 'invited')
       RETURNING ${memberColumns}`,
      [randomUUID(), email, role],
    );
    if (row === undefined) throw new Error("The member was not recorded");
    return memberRecord(row);
  };

  return {
    resolveSignIn: async (identity: SignInIdentity): Promise<SignedInMember | undefined> => {
      if (identity.issuer.trim() === "" || identity.subject.trim() === "") {
        throw new TenantDirectoryError("invalid_input", "A sign-in needs an issuer and a subject.");
      }
      const [row] = await client.transaction((executor) =>
        executor.query(
          "SELECT organisation_id, member_id, member_role FROM resolve_member_sign_in($1, $2, $3)",
          [identity.issuer, identity.subject, verifiedSignInEmail(identity) ?? null],
        ),
      );
      if (row === undefined) return undefined;
      return {
        tenantId: String(row.organisation_id),
        memberId: String(row.member_id),
        role: requireMemberRole(String(row.member_role)),
      };
    },

    createOrganisation: async (input): Promise<CreatedOrganisation> => {
      const tenantId = requireOrganisationId(input.organisationId);
      const name = requireOrganisationName(input.name);
      const email = normalizeMemberEmail(input.firstOwnerEmail);
      return client.transaction(async (executor) => {
        await executor.query("SELECT set_config('draft_loop.tenant_id', $1, true)", [tenantId]);
        const [row] = await executor.query(
          `INSERT INTO organisations (id, name) VALUES ($1, $2)
           ON CONFLICT (id) DO NOTHING
           RETURNING id, name, created_at`,
          [tenantId, name],
        );
        if (row === undefined) {
          throw new TenantDirectoryError(
            "organisation_exists",
            "An organisation with that id already exists.",
          );
        }
        const organisation: OrganisationRecord = {
          organisationId: String(row.id),
          name: String(row.name),
          createdAt: timestamp(row.created_at),
        };
        return { organisation, firstOwner: await insertMember(executor, email, "owner") };
      });
    },

    organisationName: async (organisationId) => {
      const tenantId = requireOrganisationId(organisationId);
      const [row] = await client.transaction(async (executor) => {
        await executor.query("SELECT set_config('draft_loop.tenant_id', $1, true)", [tenantId]);
        return executor.query("SELECT name FROM organisations WHERE id = $1", [tenantId]);
      });
      return row === undefined ? undefined : String(row.name);
    },

    listMembers: (organisationId) =>
      withOrganisation(
        client,
        organisationId,
        async (executor) =>
          (
            await executor.query(
              `SELECT ${memberColumns} FROM organisation_members ORDER BY invited_at, id`,
            )
          ).map(memberRecord),
        false,
      ),

    inviteMember: async (input) => {
      const email = normalizeMemberEmail(input.email);
      const role = requireMemberRole(input.role);
      try {
        return await withOrganisation(client, input.organisationId, (executor) =>
          insertMember(executor, email, role, input.maxMembers),
        );
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        throw new TenantDirectoryError(
          "member_exists",
          "That email is already invited to, or a member of, the organisation.",
        );
      }
    },

    changeRole: async (input) => {
      const role = requireMemberRole(input.role);
      const actorRole = requireMemberRole(input.actorRole);
      return withOrganisation(client, input.organisationId, async (executor) => {
        const member = await lockedMember(executor, input.memberId);
        requireManagerAuthority(actorRole, member.role, role);
        if (member.role === role) return member;
        if (role !== "owner") await requireAnotherOwner(executor, member);
        const [row] = await executor.query(
          `UPDATE organisation_members SET role = $2, updated_at = now() WHERE id = $1
           RETURNING ${memberColumns}`,
          [member.memberId, role],
        );
        if (row === undefined) throw memberNotFound();
        return memberRecord(row);
      });
    },

    removeMember: async (input) => {
      const actorRole = requireMemberRole(input.actorRole);
      return withOrganisation(client, input.organisationId, async (executor) => {
        const member = await lockedMember(executor, input.memberId);
        requireManagerAuthority(actorRole, member.role);
        await requireAnotherOwner(executor, member);
        await executor.query("DELETE FROM organisation_members WHERE id = $1", [member.memberId]);
        return member;
      });
    },

    memberSettings: createPostgresMemberSettings(client),
    betaInvites: createBetaInvites(client),
    betaWaitlist: createBetaWaitlist(client),
    feedback: createPostgresFeedback(client),
    organisationActivity: createOrganisationActivity(client),
    usageFunnel: createUsageFunnelReads(client),
    deleteExpiredReviewShares: () => deleteExpiredReviewShares(client),
    supportUsage: createSupportUsage(client),
    liveVoiceUsage: createLiveVoiceUsage(client),
    coverLetterChecks: createCoverLetterCheckCounts(client),
    close: () => client.close(),
  };
}
