import { randomBytes } from "node:crypto";
import {
  type ReviewShareAudience,
  reviewShareAudiences,
  reviewShareDefaultDays,
  type SharedReview,
  sharedReviewSchema,
} from "@draft-loop/schemas/review-share";

import type { SqlExecutor, SqlRow, SqlSession } from "./sql-client.js";

export interface ReviewShareRef {
  readonly workspaceId: string;
  readonly runId: string;
}

/** One live share as its owner sees it, with the exact copy its readers get. */
export interface StoredReviewShare {
  /** The secret part of the link. */
  readonly token: string;
  readonly audience: ReviewShareAudience;
  /** The accounts named; kept while the audience is `all`, so switching back finds them. */
  readonly emails: readonly string[];
  readonly copy: SharedReview;
  readonly copiedAt: string;
  readonly expiresAt: string;
}

export interface OpenedSharedReview {
  readonly copy: SharedReview;
  readonly copiedAt: string;
  readonly expiresAt: string;
}

/** One tenant's shared reviews. An expired share is as good as none. */
export interface ReviewShareStore {
  readonly find: (ref: ReviewShareRef) => Promise<StoredReviewShare | undefined>;
  /** Shares a review, or replaces a live share's copy and settings under the same link. */
  readonly publish: (
    input: ReviewShareRef & {
      readonly sharedBy: string;
      readonly audience: ReviewShareAudience;
      readonly emails: readonly string[];
      readonly copy: SharedReview;
      /** Without it a live share keeps its end date and a new one lasts the default period. */
      readonly days?: number;
    },
  ) => Promise<StoredReviewShare>;
  /** Changes who may read a live share or until when, never its copy. */
  readonly change: (
    input: ReviewShareRef & {
      readonly audience?: ReviewShareAudience;
      readonly emails?: readonly string[];
      readonly days?: number;
    },
  ) => Promise<StoredReviewShare | undefined>;
  /** Deletes the copy: the link opens nothing from the next request. */
  readonly stop: (ref: ReviewShareRef) => Promise<boolean>;
  /**
   * Opens a link as one of this tenant's members, whichever tenant shared it. It answers nothing
   * for an unknown, stopped or expired link and for a reader it was not shared with alike.
   */
  readonly open: (reader: {
    readonly token: string;
    readonly memberId: string;
    /** The reader's verified sign-in email, when they have one. */
    readonly email?: string;
  }) => Promise<OpenedSharedReview | undefined>;
}

const columns = "token, audience, emails, copy, copied_at, expires_at";

function timestamp(value: unknown): string {
  return (value instanceof Date ? value : new Date(String(value))).toISOString();
}

function opened(row: SqlRow): OpenedSharedReview {
  return {
    copy: sharedReviewSchema.parse(row.copy),
    copiedAt: timestamp(row.copied_at),
    expiresAt: timestamp(row.expires_at),
  };
}

function stored(row: SqlRow): StoredReviewShare {
  const audience = reviewShareAudiences.find((name) => name === row.audience);
  if (audience === undefined) throw new Error("A stored share names an unknown audience.");
  return {
    token: String(row.token),
    audience,
    emails: (row.emails as readonly unknown[]).map(String),
    ...opened(row),
  };
}

const forgetExpired = (executor: SqlExecutor, { workspaceId, runId }: ReviewShareRef) =>
  executor.query(
    "DELETE FROM review_shares WHERE workspace_id = $1 AND run_id = $2 AND expires_at <= now()",
    [workspaceId, runId],
  );

export function createReviewShareStore(client: SqlSession): ReviewShareStore {
  return {
    find: async ({ workspaceId, runId }) => {
      const [row] = await client.query(
        `SELECT ${columns} FROM review_shares
         WHERE workspace_id = $1 AND run_id = $2 AND expires_at > now()`,
        [workspaceId, runId],
      );
      return row === undefined ? undefined : stored(row);
    },

    publish: async ({ workspaceId, runId, sharedBy, audience, emails, copy, days }) =>
      client.transaction(async (executor) => {
        // An expired link stays dead: sharing again makes a new one.
        await forgetExpired(executor, { workspaceId, runId });
        const [row] = await executor.query(
          `INSERT INTO review_shares
             (workspace_id, run_id, token, shared_by, audience, emails, copy, copied_at, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, now(),
             now() + make_interval(days => coalesce($8::int, $9::int)))
           ON CONFLICT (tenant_id, workspace_id, run_id) DO UPDATE SET
             shared_by = EXCLUDED.shared_by, audience = EXCLUDED.audience,
             emails = EXCLUDED.emails, copy = EXCLUDED.copy, copied_at = EXCLUDED.copied_at,
             expires_at = CASE WHEN $8::int IS NULL THEN review_shares.expires_at
               ELSE EXCLUDED.expires_at END
           RETURNING ${columns}`,
          [
            workspaceId,
            runId,
            randomBytes(32).toString("base64url"),
            sharedBy,
            audience,
            [...emails],
            JSON.stringify(sharedReviewSchema.parse(copy)),
            days ?? null,
            reviewShareDefaultDays,
          ],
        );
        if (row === undefined) throw new Error("Sharing the review stored nothing.");
        return stored(row);
      }),

    change: async ({ workspaceId, runId, audience, emails, days }) => {
      const [row] = await client.query(
        `UPDATE review_shares SET
           audience = coalesce($3, audience),
           emails = coalesce($4::text[], emails),
           expires_at = coalesce(now() + make_interval(days => $5::int), expires_at)
         WHERE workspace_id = $1 AND run_id = $2 AND expires_at > now()
         RETURNING ${columns}`,
        [
          workspaceId,
          runId,
          audience ?? null,
          emails === undefined ? null : [...emails],
          days ?? null,
        ],
      );
      return row === undefined ? undefined : stored(row);
    },

    stop: async ({ workspaceId, runId }) => {
      const rows = await client.query(
        "DELETE FROM review_shares WHERE workspace_id = $1 AND run_id = $2 RETURNING token",
        [workspaceId, runId],
      );
      return rows.length > 0;
    },

    open: async ({ token, memberId, email }) => {
      const [row] = await client.query(
        "SELECT copy, copied_at, expires_at FROM read_shared_review($1, $2, $3)",
        [token, email ?? null, memberId],
      );
      return row === undefined ? undefined : opened(row);
    },
  };
}

/** Deletes every tenant's expired shares; resolves how many went. */
export async function deleteExpiredReviewShares(client: SqlExecutor): Promise<number> {
  const [row] = await client.query("SELECT delete_expired_review_shares() AS deleted");
  return Number(row?.deleted ?? 0);
}
