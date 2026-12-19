// Measures how fast a server starts: it launches the service several times, times each launch until
// the health address first answers 2xx, then reads the memory it holds. Run it before and after a
// runtime change to compare (docs/operations/server-startup.md).
//
//   node scripts/measure-startup.mjs --health http://127.0.0.1:18080/healthz -- node dist/main.mjs
//   node scripts/measure-startup.mjs --image draft-loop-page-fetcher:local --health /healthz
//
// With --image, each run is `docker run` publishing the container's port 8080 on a free local
// port, memory comes from `docker stats` and the image size from `docker image inspect`.
import { execFile, spawn } from "node:child_process";
import console from "node:console";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Reads the command line: options before `--`, the command to launch after it. */
export function parseArguments(argv) {
  const separator = argv.indexOf("--");
  const options = separator === -1 ? argv : argv.slice(0, separator);
  const command = separator === -1 ? [] : argv.slice(separator + 1);
  const parsed = { runs: 5, timeoutMs: 60_000, envFile: undefined, image: undefined, command };
  for (let index = 0; index < options.length; index += 2) {
    const [name, value] = [options[index], options[index + 1]];
    if (value === undefined) throw new Error(`${name} needs a value.`);
    if (name === "--health") parsed.health = value;
    else if (name === "--runs") parsed.runs = positive(name, value);
    else if (name === "--timeout-ms") parsed.timeoutMs = positive(name, value);
    else if (name === "--image") parsed.image = value;
    else if (name === "--env-file") parsed.envFile = value;
    else throw new Error(`Unknown option ${name}.`);
  }
  if (parsed.health === undefined) throw new Error("Give --health, the address that answers 2xx.");
  if ((parsed.image === undefined) === (command.length === 0)) {
    throw new Error("Give either --image or a command after --, not both.");
  }
  if (parsed.image === undefined && !/^https?:\/\//u.test(parsed.health)) {
    throw new Error("Without --image, --health must be a full http address.");
  }
  if (parsed.image !== undefined && !parsed.health.startsWith("/")) {
    throw new Error("With --image, --health is a path such as /healthz.");
  }
  return parsed;
}

function positive(name, value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1)
    throw new Error(`${name} must be a positive integer.`);
  return number;
}

/** Median, 95th percentile, minimum and maximum of a list of numbers, rounded to whole units. */
export function summarize(values) {
  if (values.length === 0) throw new Error("Nothing to summarize.");
  const sorted = [...values].sort((a, b) => a - b);
  const at = (share) => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1)];
  return {
    median: Math.round(at(0.5)),
    p95: Math.round(at(0.95)),
    min: Math.round(sorted[0]),
    max: Math.round(sorted.at(-1)),
  };
}

/** Parses the memory column of `docker stats`, such as "33.4MiB / 7.6GiB", into megabytes. */
export function dockerMemoryMb(text) {
  const match = /^\s*([\d.]+)\s*([KMG]i?B|B)/u.exec(text);
  if (match === null) throw new Error(`Unreadable docker memory: ${text}`);
  const scale = {
    B: 1 / 1024 ** 2,
    KiB: 1 / 1024,
    KB: 1 / 1024,
    MiB: 1,
    MB: 1,
    GiB: 1024,
    GB: 1024,
  };
  return Number(match[1]) * scale[match[2]];
}

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function waitForHealth(url, child, timeoutMs) {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`The service exited with code ${child.exitCode}.`);
    try {
      const response = await globalThis.fetch(url, {
        signal: globalThis.AbortSignal.timeout(1_000),
      });
      await response.arrayBuffer();
      if (response.ok) return;
    } catch {
      // Not listening yet.
    }
    await sleep(5);
  }
  throw new Error(`No 2xx answer from ${url} within ${timeoutMs} ms.`);
}

/** Resident memory of a process and all its descendants, in megabytes (Linux /proc). */
async function processTreeMb(rootPid) {
  const { stdout } = await run("ps", ["-e", "-o", "pid=,ppid=,rss="]);
  const rows = stdout
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/u).map(Number));
  const tree = new Set([rootPid]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [pid, parent] of rows) {
      if (tree.has(parent) && !tree.has(pid)) {
        tree.add(pid);
        grew = true;
      }
    }
  }
  return rows.filter(([pid]) => tree.has(pid)).reduce((sum, [, , rss]) => sum + rss, 0) / 1024;
}

async function measureOnce(options, index) {
  let child;
  let url = options.health;
  let container;
  if (options.image !== undefined) {
    const port = await freePort();
    container = `measure-startup-${process.pid}-${index}`;
    const env = options.envFile === undefined ? [] : ["--env-file", options.envFile];
    url = `http://127.0.0.1:${port}${options.health}`;
    child = spawn(
      "docker",
      ["run", "--rm", "--name", container, "-p", `127.0.0.1:${port}:8080`, ...env, options.image],
      { stdio: "ignore" },
    );
  } else {
    const env = { ...process.env, ...(await readEnvFile(options.envFile)) };
    child = spawn(options.command[0], options.command.slice(1), { stdio: "ignore", env });
  }
  const started = performance.now();
  try {
    await waitForHealth(url, child, options.timeoutMs);
    const startupMs = performance.now() - started;
    await sleep(500);
    const memoryMb =
      container === undefined
        ? await processTreeMb(child.pid)
        : dockerMemoryMb(
            (await run("docker", ["stats", "--no-stream", "--format", "{{.MemUsage}}", container]))
              .stdout,
          );
    return { startupMs, memoryMb };
  } finally {
    if (container !== undefined)
      await run("docker", ["stop", "-t", "2", container]).catch(() => {});
    child.kill("SIGTERM");
    await new Promise((resolve) =>
      child.exitCode !== null ? resolve() : child.once("exit", resolve),
    );
  }
}

async function readEnvFile(path) {
  if (path === undefined) return {};
  const entries = (await readFile(path, "utf8"))
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.includes("=") && !line.startsWith("#"))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]);
  return Object.fromEntries(entries);
}

export async function measureStartup(options) {
  const runs = [];
  for (let index = 0; index < options.runs; index += 1)
    runs.push(await measureOnce(options, index));
  const result = {
    target: options.image ?? options.command.join(" "),
    runs: runs.length,
    startupMs: summarize(runs.map((entry) => entry.startupMs)),
    memoryMb: summarize(runs.map((entry) => entry.memoryMb)),
  };
  if (options.image !== undefined) {
    const { stdout } = await run("docker", [
      "image",
      "inspect",
      "--format",
      "{{.Size}}",
      options.image,
    ]);
    result.imageMb = Math.round(Number(stdout.trim()) / 1024 ** 2);
  }
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    console.log(JSON.stringify(await measureStartup(parseArguments(process.argv.slice(2)))));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
