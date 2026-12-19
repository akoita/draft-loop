import assert from "node:assert/strict";
import { createServer } from "node:http";
import process from "node:process";
import { describe, it } from "node:test";

import { dockerMemoryMb, measureStartup, parseArguments, summarize } from "./measure-startup.mjs";

describe("measure-startup", () => {
  it("reads a command run and an image run", () => {
    const command = parseArguments([
      "--health",
      "http://127.0.0.1:1/h",
      "--runs",
      "3",
      "--",
      "node",
      "x.mjs",
    ]);
    assert.deepEqual(command.command, ["node", "x.mjs"]);
    assert.equal(command.runs, 3);
    const image = parseArguments(["--image", "draft-loop-api:local", "--health", "/v1/health"]);
    assert.equal(image.image, "draft-loop-api:local");
    assert.equal(image.runs, 5);
  });

  it("refuses unclear runs", () => {
    assert.throws(() => parseArguments(["--", "node"]), /--health/u);
    assert.throws(() => parseArguments(["--health", "/h"]), /either --image/u);
    assert.throws(
      () => parseArguments(["--image", "x", "--health", "/h", "--", "node"]),
      /either/u,
    );
    assert.throws(() => parseArguments(["--health", "/h", "--", "node"]), /full http/u);
    assert.throws(() => parseArguments(["--image", "x", "--health", "http://a/h"]), /path/u);
    assert.throws(
      () => parseArguments(["--health", "http://a/h", "--runs", "0", "--", "n"]),
      /positive/u,
    );
    assert.throws(
      () => parseArguments(["--health", "http://a/h", "--colour", "x", "--", "n"]),
      /Unknown/u,
    );
  });

  it("summarizes runs", () => {
    assert.deepEqual(summarize([30, 10, 20.4]), { median: 20, p95: 30, min: 10, max: 30 });
    assert.deepEqual(summarize([5]), { median: 5, p95: 5, min: 5, max: 5 });
    assert.throws(() => summarize([]), /Nothing/u);
  });

  it("reads docker memory in megabytes", () => {
    assert.equal(dockerMemoryMb("33.5MiB / 7.6GiB"), 33.5);
    assert.equal(dockerMemoryMb("1.5GiB / 8GiB"), 1536);
    assert.equal(dockerMemoryMb("512KiB / 8GiB"), 0.5);
    assert.throws(() => dockerMemoryMb("n/a"), /Unreadable/u);
  });

  it("times a real process until it answers", async () => {
    const probe = createServer();
    await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const { port } = probe.address();
    await new Promise((resolve) => probe.close(resolve));
    const script = `require("node:http").createServer((q, r) => r.end("ok")).listen(${port}, "127.0.0.1")`;
    const result = await measureStartup(
      parseArguments([
        "--health",
        `http://127.0.0.1:${port}/`,
        "--runs",
        "2",
        "--",
        process.execPath,
        "-e",
        script,
      ]),
    );
    assert.equal(result.runs, 2);
    assert.ok(result.startupMs.median > 0);
    assert.ok(result.memoryMb.median > 5);
  });
});
