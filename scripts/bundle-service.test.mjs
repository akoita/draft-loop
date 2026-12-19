import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { URL } from "node:url";

import { bundleOptions, bundleService, isThirdParty, outputName } from "./bundle-service.mjs";

describe("bundle-service", () => {
  it("keeps only third-party packages external", () => {
    assert.equal(isThirdParty("pg"), true);
    assert.equal(isThirdParty("@google-cloud/storage"), true);
    assert.equal(isThirdParty("@draft-loop/domain"), false);
    assert.equal(isThirdParty("node:fs"), false);
    assert.equal(isThirdParty("./local.js"), false);
    assert.equal(isThirdParty("../up.js"), false);
  });

  it("names each output after its entry", () => {
    assert.equal(outputName("src/main.ts"), "main.mjs");
    assert.equal(outputName("src/server.ts"), "server.mjs");
  });

  it("refuses no entry and two entries writing one file", () => {
    assert.throws(() => bundleOptions("apps/worker", []), /at least one entry/u);
    assert.throws(
      () => bundleOptions("apps/worker", ["src/main.ts", "other/main.ts"]),
      /same file/u,
    );
  });

  it("bundles relative code and leaves third-party imports to node_modules", async () => {
    const app = await mkdtemp(join(tmpdir(), "bundle-service-"));
    try {
      await mkdir(join(app, "src"));
      await writeFile(join(app, "src", "helper.ts"), "export const greeting: string = 'hello';\n");
      await writeFile(
        join(app, "src", "main.ts"),
        "import { z } from 'zod';\nimport { greeting } from './helper.js';\nconsole.log(greeting, typeof z);\n",
      );
      const [file] = await bundleService(app, ["src/main.ts"]);
      const output = await readFile(file, "utf8");
      assert.match(output, /from "zod"/u);
      assert.match(output, /"hello"/u);
      assert.doesNotMatch(output, /helper\.js/u);
      assert.match(output, /__draftLoopCreateRequire/u);
      await readFile(`${file}.map`, "utf8");
    } finally {
      await rm(app, { recursive: true, force: true });
    }
  });

  it("makes each server image run the bundle it builds", async () => {
    const images = {
      api: ["src/server.ts", "dist/server.mjs"],
      mcp: ["src/main.ts", "dist/main.mjs"],
      "page-fetcher": ["src/main.ts", "dist/main.mjs"],
      worker: ["src/main.ts", "dist/main.mjs"],
    };
    for (const [app, [entry, bundle]] of Object.entries(images)) {
      const dockerfile = await readFile(
        new URL(`../apps/${app}/Dockerfile`, import.meta.url),
        "utf8",
      );
      assert.ok(
        dockerfile.includes(`RUN node scripts/bundle-service.mjs apps/${app} ${entry}\n`),
        `${app} bundles ${entry}`,
      );
      assert.match(
        dockerfile,
        new RegExp(`\\nCMD \\["node", "--enable-source-maps", "${bundle}"[\\],]`, "u"),
        `${app} starts ${bundle}`,
      );
    }
  });

  it("runs the page fetcher as a Bun executable, with Node as the rollback", async () => {
    const dockerfile = await readFile(
      new URL("../apps/page-fetcher/Dockerfile", import.meta.url),
      "utf8",
    );
    assert.match(dockerfile, /^ARG RUNTIME=bun$/mu);
    assert.match(dockerfile, /^FROM oven\/bun:\d+\.\d+\.\d+-debian AS compiled$/mu);
    assert.match(dockerfile, /RUN bun compile src\/main\.ts --outfile \/out\/page-fetcher\n/u);
    assert.match(dockerfile, /^FROM base AS runtime-node$/mu);
    assert.match(dockerfile, /^FROM base AS runtime-bun$/mu);
    assert.match(dockerfile, /\nFROM runtime-\$\{RUNTIME\}\n$/u);
  });
});
