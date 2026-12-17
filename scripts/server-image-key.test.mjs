import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { URL } from "node:url";

import { imageKey, imageSeeds, isoWeek, packageClosure, parseLsTree } from "./server-image-key.mjs";

const packages = new Map([
  ["@draft-loop/api", { dir: "apps/api", dependencies: new Set(["@draft-loop/domain", "zod"]) }],
  ["@draft-loop/web", { dir: "apps/web", dependencies: new Set(["@draft-loop/ui"]) }],
  ["@draft-loop/ui", { dir: "packages/ui", dependencies: new Set(["@draft-loop/domain"]) }],
  ["@draft-loop/worker", { dir: "apps/worker", dependencies: new Set(["@draft-loop/domain"]) }],
  ["@draft-loop/page-fetcher", { dir: "apps/page-fetcher", dependencies: new Set() }],
  ["@draft-loop/mcp", { dir: "apps/mcp", dependencies: new Set(["@draft-loop/schemas"]) }],
  ["@draft-loop/schemas", { dir: "packages/schemas", dependencies: new Set() }],
  ["@draft-loop/domain", { dir: "packages/domain", dependencies: new Set() }],
]);

const rootObjects = parseLsTree(
  [
    "100644 blob 1111111111111111111111111111111111111111\tpnpm-lock.yaml",
    "100644 blob 2222222222222222222222222222222222222222\tREADME.md",
    "100644 blob 3333333333333333333333333333333333333333\tserver-release.json",
    "040000 tree 4444444444444444444444444444444444444444\tdocs",
  ].join("\n"),
);

const inputObjects = parseLsTree(
  [
    "040000 tree aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\tapps/mcp",
    "040000 tree bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\tpackages/schemas",
    "040000 tree cccccccccccccccccccccccccccccccccccccccc\tscripts",
    "100644 blob dddddddddddddddddddddddddddddddddddddddd\t.github/workflows/server-commit-images.yml",
  ].join("\n"),
);

const key = (changes = {}) =>
  imageKey("mcp", {
    packages,
    rootObjects: new Map([...rootObjects, ...(changes.root ?? [])]),
    inputObjects: new Map([...inputObjects, ...(changes.inputs ?? [])]),
    salt: changes.salt ?? "2026-W51",
  });

describe("server image key", () => {
  it("covers each image's workspace packages and their workspace dependencies", () => {
    assert.deepEqual(packageClosure(packages, imageSeeds.api), [
      "apps/api",
      "apps/web",
      "packages/domain",
      "packages/ui",
    ]);
    assert.deepEqual(packageClosure(packages, imageSeeds.mcp), ["apps/mcp", "packages/schemas"]);
    assert.throws(() => packageClosure(packages, ["@draft-loop/missing"]), /not a workspace/u);
  });

  it("changes when an input changes", () => {
    const base = key();
    assert.match(base, /^[0-9a-f]{16}$/u);
    assert.equal(key(), base);
    const tree = { type: "tree", id: "e".repeat(40) };
    const blob = { type: "blob", id: "f".repeat(40) };
    assert.notEqual(key({ inputs: [["packages/schemas", tree]] }), base);
    assert.notEqual(key({ inputs: [["scripts", tree]] }), base);
    assert.notEqual(key({ root: [["pnpm-lock.yaml", blob]] }), base);
    assert.notEqual(key({ root: [["new-config.json", blob]] }), base);
    assert.notEqual(key({ salt: "2026-W52" }), base);
  });

  it("ignores what no image reads", () => {
    const base = key();
    const blob = { type: "blob", id: "f".repeat(40) };
    assert.equal(key({ root: [["README.md", blob]] }), base);
    assert.equal(key({ root: [["server-release.json", blob]] }), base);
    assert.equal(key({ root: [["docs", { type: "tree", id: "e".repeat(40) }]] }), base);
    // Another app's folder is not an input of the MCP image.
    assert.equal(key({ inputs: [["apps/api", { type: "tree", id: "e".repeat(40) }]] }), base);
  });

  it("names ISO weeks", () => {
    assert.equal(isoWeek(new Date("2026-12-17T03:00:00Z")), "2026-W51");
    assert.equal(isoWeek(new Date("2027-01-01T00:00:00Z")), "2026-W53");
    assert.equal(isoWeek(new Date("2026-01-01T00:00:00Z")), "2026-W01");
  });
});

describe("server commit images workflow", async () => {
  const workflow = await readFile(
    new URL("../.github/workflows/server-commit-images.yml", import.meta.url),
    "utf8",
  );

  it("reuses the image of the same inputs and builds only a new one", () => {
    assert.match(workflow, /node scripts\/server-image-key\.mjs "\$APP"/u);
    assert.match(
      workflow,
      /imagetools create --tag "\$IMAGE:sha-\$GITHUB_SHA" "\$IMAGE:content-\$KEY"/u,
    );
    assert.match(workflow, /if: steps\.reuse\.outputs\.reused != 'true'/u);
    assert.match(workflow, /\$\{\{ env\.IMAGE \}\}:content-\$\{\{ env\.KEY \}\}/u);
  });
});
