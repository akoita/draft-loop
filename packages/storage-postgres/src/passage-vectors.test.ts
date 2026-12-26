import { passageTextHash } from "@draft-loop/storage/passage-vectors";
import {
  expectPassageVectorStore,
  fixturePassageModel,
} from "@draft-loop/storage/passage-vectors-conformance";
import { describe, expect, it } from "vitest";
import { createTestSchema } from "./test-schema.js";

/** Set by the Postgres CI job and by developers with a local server; skipped without it. */
const connectionString = process.env.DRAFT_LOOP_TEST_POSTGRES_URL;

describe.runIf(connectionString !== undefined)("Postgres passage vectors", () => {
  it("keeps the store contract per tenant, only for a workspace that exists", async () => {
    const { openTenancy, drop } = await createTestSchema(connectionString ?? "", "passage_vectors");
    const tenancy = await openTenancy();
    try {
      const store = tenancy.forTenant("tenant-a");
      const textHash = passageTextHash("Fictional line.");
      const save = (workspaceId: string) =>
        store.passageVectors.savePassageVectors(workspaceId, fixturePassageModel, [
          { textHash, vector: new Float32Array([1, 2, 3]) },
        ]);
      await expect(save("erased")).rejects.toMatchObject({ code: "23503" });

      const at = "2026-12-26T10:00:00.000Z";
      await store.saveWorkspace({ id: "owner", state: "collecting", createdAt: at, updatedAt: at });
      await expectPassageVectorStore(
        store.passageVectors,
        tenancy.forTenant("tenant-b").passageVectors,
      );
    } finally {
      await tenancy.close();
      await drop();
    }
  });
});
