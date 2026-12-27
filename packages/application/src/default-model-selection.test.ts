import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { economyDefaultModelPair } from "./default-model-selection.js";
import { createTestApplicationDriver } from "./embedded-test-support.js";

const roots: string[] = [];
const io = { write: () => undefined };

async function newWorkspaceRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "draft-loop-default-selection-"));
  roots.push(root);
  await mkdir(join(root, "evidence"), { recursive: true });
  await writeFile(join(root, "job.md"), "TypeScript systems engineer\n", "utf8");
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("economy defaults for new workspaces", () => {
  it("keeps the built-in defaults equal to the economy preset", async () => {
    const root = await newWorkspaceRoot();
    const driver = createTestApplicationDriver();
    const workspace = await driver.initialize(
      { root, jobDescription: "job.md", sources: "evidence" },
      io,
    );
    expect(economyDefaultModelPair()).toEqual({
      author: { company: "anthropic", model: "claude-haiku-5-5" },
      critic: { company: "openai", model: "gpt-6-luna" },
    });
    expect({ author: workspace.author, critic: workspace.critic }).toEqual(
      economyDefaultModelPair(),
    );
  });
});
