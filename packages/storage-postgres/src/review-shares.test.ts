import type { SharedReview } from "@draft-loop/schemas/review-share";
import { describe, expect, it } from "vitest";

import type { ReviewShareStore } from "./review-shares.js";
import { createPostgresTenantDirectory } from "./tenant-directory.js";
import { createTestSchema, runtimeRoleUrl } from "./test-schema.js";

/** Set by the Postgres CI job and by developers with a local server; skipped without it. */
const connectionString = process.env.DRAFT_LOOP_TEST_POSTGRES_URL;

const copy = (version: number): SharedReview => ({
  candidateName: "Camille Moreau",
  job: "Northwind - Billing Engineer",
  version,
  shows: { contactDetails: false, evidenceQuotes: false, decisions: false },
  sections: [],
  findings: [],
});

const ref = { workspaceId: "record-1", runId: "run-1" };
const dayMs = 24 * 60 * 60 * 1000;

describe.runIf(connectionString !== undefined)("Postgres review shares", () => {
  const url = connectionString ?? "";

  async function withTenancy(
    use: (setup: {
      readonly schema: Awaited<ReturnType<typeof createTestSchema>>;
      readonly sharesOf: (tenant: string) => ReviewShareStore;
    }) => Promise<void>,
  ) {
    const schema = await createTestSchema(url, "review_shares");
    const tenancy = await schema.openTenancy();
    try {
      await use({ schema, sharesOf: (tenant) => tenancy.forTenant(tenant).reviewShares });
    } finally {
      await tenancy.close();
      await schema.drop();
    }
  }

  const publish = {
    ...ref,
    sharedBy: "member-owner",
    audience: "selected" as const,
    emails: ["reader@example.test"],
    copy: copy(3),
    days: 30,
  };
  const reader = { memberId: "member-reader", email: "reader@example.test" };

  it("opens for a named reader of another organisation and refuses everyone else", async () => {
    await withTenancy(async ({ sharesOf }) => {
      const { token, expiresAt } = await sharesOf("org-a").publish(publish);

      const opened = await sharesOf("org-b").open({ token, ...reader });
      expect(opened?.copy).toEqual(copy(3));
      expect(Date.parse(expiresAt) - Date.now()).toBeGreaterThan(29 * dayMs);

      const other = sharesOf("org-c");
      const someone = { memberId: "member-x" };
      for (const refused of [
        other.open({ token, ...someone, email: "other@example.test" }),
        other.open({ token, ...someone }),
        // The sharer's member id means nothing in another organisation.
        other.open({ token, memberId: "member-owner" }),
        // A colleague of the owner is a reader like any other.
        sharesOf("org-a").open({ token, ...someone, email: "colleague@example.test" }),
        other.open({ token: "A".repeat(43), ...reader }),
      ]) {
        await expect(refused).resolves.toBeUndefined();
      }
      await expect(
        sharesOf("org-a").open({ token, memberId: "member-owner" }),
      ).resolves.toBeDefined();
    });
  });

  it("opens for any account when shared with all, and for the named ones again after", async () => {
    await withTenancy(async ({ sharesOf }) => {
      const owner = sharesOf("org-a");
      const { token } = await owner.publish(publish);
      const stranger = { token, memberId: "member-x", email: "other@example.test" };

      await owner.change({ ...ref, audience: "all" });
      await expect(sharesOf("org-c").open(stranger)).resolves.toBeDefined();

      const back = await owner.change({ ...ref, audience: "selected" });
      expect(back).toMatchObject({ token, emails: ["reader@example.test"] });
      await expect(sharesOf("org-c").open(stranger)).resolves.toBeUndefined();

      // Removing one person closes the link for them at once.
      await owner.change({ ...ref, emails: ["other@example.test"] });
      await expect(sharesOf("org-b").open({ token, ...reader })).resolves.toBeUndefined();
      await expect(sharesOf("org-c").open(stranger)).resolves.toBeDefined();
    });
  });

  it("keeps the shared version until it is replaced, under the same link", async () => {
    await withTenancy(async ({ sharesOf }) => {
      const owner = sharesOf("org-a");
      const { token } = await owner.publish(publish);
      const shortened = await owner.change({ ...ref, days: 7 });
      const { days: _days, ...undated } = publish;
      const replaced = await owner.publish({ ...undated, copy: copy(4) });

      expect(replaced.token).toBe(token);
      // Replacing the copy never extends the share by itself.
      expect(replaced.expiresAt).toBe(shortened?.expiresAt);
      expect((await sharesOf("org-b").open({ token, ...reader }))?.copy.version).toBe(4);
    });
  });

  it("never shows, changes or stops another organisation's share", async () => {
    await withTenancy(async ({ sharesOf }) => {
      const { token } = await sharesOf("org-a").publish(publish);
      const other = sharesOf("org-b");

      await expect(other.find(ref)).resolves.toBeUndefined();
      await expect(other.change({ ...ref, audience: "all" })).resolves.toBeUndefined();
      await expect(other.stop(ref)).resolves.toBe(false);
      await expect(other.open({ token, ...reader })).resolves.toBeDefined();
    });
  });

  it("opens nothing once stopped, and shares again under a new link", async () => {
    await withTenancy(async ({ schema, sharesOf }) => {
      const owner = sharesOf("org-a");
      const { token } = await owner.publish(publish);

      await expect(owner.stop(ref)).resolves.toBe(true);
      await expect(sharesOf("org-b").open({ token, ...reader })).resolves.toBeUndefined();
      await expect(schema.admin.query("SELECT 1 FROM review_shares")).resolves.toEqual([]);

      const again = await owner.publish(publish);
      expect(again.token).not.toBe(token);
    });
  });

  it("opens nothing once expired, and the sweep deletes the copy", async () => {
    await withTenancy(async ({ schema, sharesOf }) => {
      const owner = sharesOf("org-a");
      const { token } = await owner.publish(publish);
      await owner.publish({ ...publish, runId: "run-2" });
      await schema.admin.query(
        "UPDATE review_shares SET expires_at = now() - interval '1 second' WHERE run_id = 'run-1'",
      );

      await expect(owner.find(ref)).resolves.toBeUndefined();
      await expect(owner.change({ ...ref, days: 90 })).resolves.toBeUndefined();
      await expect(sharesOf("org-b").open({ token, ...reader })).resolves.toBeUndefined();

      const directory = await createPostgresTenantDirectory({
        connectionString: runtimeRoleUrl(url),
        schema: schema.schema,
        maxConnections: 1,
      });
      try {
        await expect(directory.deleteExpiredReviewShares()).resolves.toBe(1);
        await expect(directory.deleteExpiredReviewShares()).resolves.toBe(0);
      } finally {
        await directory.close();
      }
      const left = await schema.admin.query("SELECT run_id FROM review_shares");
      expect(left).toEqual([{ run_id: "run-2" }]);

      // An expired link stays dead when the review is shared again.
      const again = await owner.publish(publish);
      expect(again.token).not.toBe(token);
    });
  });
});
