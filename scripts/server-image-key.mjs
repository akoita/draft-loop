#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import console from "node:console";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

// Names a server image by what it is built from, so a commit that does not touch an app reuses
// that app's image instead of building it again (Server commit images workflow). The key covers
// the app's workspace packages and their workspace dependencies, the app's Dockerfile, the
// repository's root files (lockfile, manifests, toolchain), `scripts/` and the workflow itself.
// Any root file counts unless it is listed below as unread by every image, so a new file is safe.
// A period salt (the ISO week) makes every image rebuild once a week for base image updates.

// The workspace packages each image installs, beside its own app.
export const imageSeeds = {
  api: ["@draft-loop/api", "@draft-loop/web"],
  worker: ["@draft-loop/worker"],
  "page-fetcher": ["@draft-loop/page-fetcher"],
  mcp: ["@draft-loop/mcp"],
};

// Root files that no image reads: documentation and the release notes' text.
const unreadRootFiles = new Set(["release.json", "server-release.json"]);
const isUnreadRootFile = (name) => unreadRootFiles.has(name) || name.endsWith(".md");

// The workflow and the folder of build helpers: a change to how images are built rebuilds them.
const buildInputs = ["scripts", ".github/workflows/server-commit-images.yml"];

const workspaceRoots = ["apps", "packages"];
// Its own pnpm project, outside the workspace (pnpm-workspace.yaml).
const outsideWorkspace = new Set(["apps/mobile"]);

/** Reads every workspace package's name, folder and workspace dependencies. */
export function readWorkspace(root) {
  const packages = new Map();
  for (const parent of workspaceRoots) {
    for (const entry of readdirSync(join(root, parent), { withFileTypes: true })) {
      const dir = `${parent}/${entry.name}`;
      const manifestPath = join(root, dir, "package.json");
      if (!entry.isDirectory() || outsideWorkspace.has(dir) || !existsSync(manifestPath)) continue;
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      const dependencies = new Set();
      for (const field of [
        "dependencies",
        "devDependencies",
        "optionalDependencies",
        "peerDependencies",
      ]) {
        for (const name of Object.keys(manifest[field] ?? {})) dependencies.add(name);
      }
      packages.set(manifest.name, { dir, dependencies });
    }
  }
  return packages;
}

/** The folders of the seed packages and every workspace package they depend on, sorted. */
export function packageClosure(packages, seeds) {
  const dirs = new Set();
  const pending = [...seeds];
  const seen = new Set();
  while (pending.length > 0) {
    const name = pending.pop();
    if (seen.has(name)) continue;
    seen.add(name);
    const found = packages.get(name);
    if (!found) {
      if (seeds.includes(name)) throw new Error(`${name} is not a workspace package`);
      continue;
    }
    dirs.add(found.dir);
    for (const dependency of found.dependencies) {
      if (packages.has(dependency)) pending.push(dependency);
    }
  }
  return [...dirs].sort();
}

/** The git object ids of the paths, from `git ls-tree` output lines. */
export function parseLsTree(output) {
  const objects = new Map();
  for (const line of output.split("\n")) {
    const match = /^\d+ (blob|tree|commit) ([0-9a-f]+)\t(.+)$/u.exec(line);
    if (match) objects.set(match[3], { type: match[1], id: match[2] });
  }
  return objects;
}

/** Hashes the image's input object ids and the salt into a 16-character key. */
export function imageKey(image, { packages, rootObjects, inputObjects, salt }) {
  const seeds = imageSeeds[image];
  if (!seeds) throw new Error(`${image} is not a server image`);
  const lines = [`image ${image}`, `salt ${salt}`];
  for (const [name, object] of [...rootObjects].sort(([a], [b]) => a.localeCompare(b))) {
    if (object.type === "blob" && !isUnreadRootFile(name)) lines.push(`${object.id} ${name}`);
  }
  for (const path of [...packageClosure(packages, seeds), ...buildInputs]) {
    // A path the commit lacks still changes the key, so adding it later rebuilds.
    lines.push(`${inputObjects.get(path)?.id ?? "absent"} ${path}`);
  }
  return createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 16);
}

/** The ISO week of the date, such as 2026-W51. */
export function isoWeek(date) {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const weekday = day.getUTCDay() || 7;
  day.setUTCDate(day.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function main([image, commit = "HEAD"]) {
  if (!image) {
    console.error("Usage: node scripts/server-image-key.mjs <image> [commit]");
    process.exit(2);
  }
  const root = process.cwd();
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  const packages = readWorkspace(root);
  const paths = [...packageClosure(packages, imageSeeds[image] ?? []), ...buildInputs];
  const inputObjects = parseLsTree(git("ls-tree", commit, "--", ...paths));
  const rootObjects = parseLsTree(git("ls-tree", commit));
  const salt = process.env.SERVER_IMAGE_KEY_SALT ?? isoWeek(new Date());
  console.log(imageKey(image, { packages, rootObjects, inputObjects, salt }));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
