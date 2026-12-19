// Bundles a server app's entry points and the workspace packages they import into ES modules under
// the app's `dist/`, so its image starts plain JavaScript instead of compiling TypeScript with tsx
// on every cold start. Third-party packages stay external and load from the installed
// `node_modules`, as they do under tsx.
//
//   node scripts/bundle-service.mjs <app directory> <entry> [<entry> ...]
//   node scripts/bundle-service.mjs apps/worker src/main.ts   ->   apps/worker/dist/main.mjs
import console from "node:console";
import { basename, extname, join, resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const workspaceScope = "@draft-loop/";

// Some external packages are CommonJS and call `require`, which an ES module lacks.
export const requireBanner =
  "import { createRequire as __draftLoopCreateRequire } from 'node:module'; const require = __draftLoopCreateRequire(import.meta.url);";

/** True when a bare import should stay external: a third-party package, not a workspace one. */
export function isThirdParty(specifier) {
  return (
    /^[^./]/u.test(specifier) &&
    !specifier.startsWith(workspaceScope) &&
    !specifier.startsWith("node:")
  );
}

/** The output file for an entry, such as `src/main.ts` -> `dist/main.mjs`. */
export function outputName(entry) {
  return `${basename(entry, extname(entry))}.mjs`;
}

/** The esbuild options for one app; exported so tests can check them without building. */
export function bundleOptions(appDirectory, entries) {
  if (entries.length === 0) throw new Error("Name at least one entry point to bundle.");
  const names = entries.map(outputName);
  if (new Set(names).size !== names.length) {
    throw new Error(`Two entry points would write the same file: ${names.join(", ")}.`);
  }
  return {
    absWorkingDir: resolve(appDirectory),
    entryPoints: Object.fromEntries(
      entries.map((entry) => [basename(entry, extname(entry)), entry]),
    ),
    outdir: "dist",
    outExtension: { ".js": ".mjs" },
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    sourcemap: true,
    logLevel: "warning",
    banner: { js: requireBanner },
    plugins: [
      {
        name: "external-third-party",
        setup(context) {
          context.onResolve({ filter: /^[^./]/ }, (args) =>
            isThirdParty(args.path) ? { path: args.path, external: true } : undefined,
          );
        },
      },
    ],
  };
}

export async function bundleService(appDirectory, entries) {
  const { build } = await import("esbuild");
  await build(bundleOptions(appDirectory, entries));
  return entries.map((entry) => join(appDirectory, "dist", outputName(entry)));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [appDirectory, ...entries] = process.argv.slice(2);
  if (appDirectory === undefined || entries.length === 0) {
    console.error("Usage: node scripts/bundle-service.mjs <app directory> <entry> [<entry> ...]");
    process.exit(2);
  }
  for (const file of await bundleService(appDirectory, entries)) console.log(file);
}
