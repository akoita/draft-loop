import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createTestApplicationDriver,
  createTestKnowledge,
  openTestKnowledgeStore,
} from "./embedded-test-support.js";
import { withKnowledgeStoreOpener } from "./knowledge-store-opener.js";
import { writeWorkspaceEvidenceMode } from "./workspace-evidence-mode.js";

const silent = { write: () => undefined };
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

/** A fixture workspace whose only career evidence is one synthetic knowledge base. */
async function knowledgeOnlyWorkspace(): Promise<{ root: string; storeRoot: string }> {
  const root = await mkdtemp(join(tmpdir(), "draft-loop-opener-"));
  roots.push(root);
  await mkdir(join(root, "evidence"));
  await writeFile(join(root, "job.md"), "Build TypeScript tools with deterministic testing.\n");
  const storeRoot = join(root, "candidate-store");
  const sourcePath = join(root, "career.md");
  await writeFile(
    sourcePath,
    "# Experience\n\n## Engineer, Example Ledger (2020-2024)\n\nBuilt TypeScript tools with deterministic testing.\n",
  );
  const ids = ["opener-store", "opener-ckb", "opener-source", "opener-version"];
  const service = createTestKnowledge({
    generateId: () => ids.shift() ?? "unexpected-id",
    now: () => "2026-10-21T10:00:00.000Z",
  });
  await service.initializeStore({ storeRoot });
  await service.importKnowledgeSourceFile({ storeRoot, knowledgeBaseId: "opener-ckb", sourcePath });
  return { root, storeRoot };
}

describe("knowledge store opener", () => {
  it.each(["retrieval", "full-source"] as const)(
    "reads a %s fixture round's evidence through the store opener of the call",
    async (mode) => {
      const { root, storeRoot } = await knowledgeOnlyWorkspace();
      const driver = createTestApplicationDriver();
      await driver.initialize(
        { root, jobDescription: "job.md", sources: "evidence", fixtureMode: true },
        silent,
      );
      await driver.configureKnowledgeSelection(
        { root, entries: [{ storeRoot, storeId: "opener-store", knowledgeBaseId: "opener-ckb" }] },
        silent,
      );
      await writeWorkspaceEvidenceMode(root, mode);
      const opened: string[] = [];
      const opener = async (reference: string) => {
        opened.push(reference);
        return openTestKnowledgeStore(reference);
      };

      const resumed = await withKnowledgeStoreOpener(opener, async () => {
        const begun = await driver.begin({ root, allowProviderData: false }, silent);
        return driver.resume({ root, runId: begun.runId, allowProviderData: false }, silent);
      });

      expect(resumed.state).toBe("awaiting-approval");
      expect(opened.length).toBeGreaterThan(0);
      expect(new Set(opened)).toEqual(new Set([storeRoot]));
    },
    120_000,
  );
});
