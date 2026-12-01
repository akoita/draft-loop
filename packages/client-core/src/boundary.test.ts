import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const sourceDirectory = dirname(fileURLToPath(import.meta.url));

/** What a module here may import: its own modules and catalogs, the domain contracts and Lingui's core. */
const allowed = [
  /^\.\/[a-z0-9.-]+\.js$/u,
  // The compiled screen translations (#3363).
  /^\.\/locales\/[a-z]+\/messages\.js$/u,
  /^@draft-loop\/domain(?:\/[a-z0-9-]+)?$/u,
  /^@lingui\/core(?:\/macro)?$/u,
];

/** Browser-only globals a phone host does not have. */
const browserGlobals = /\b(?:window|document|navigator|localStorage|sessionStorage)\s*[.[]/u;

const sources = () =>
  readdirSync(sourceDirectory)
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .map((file) => ({ file, text: readFileSync(join(sourceDirectory, file), "utf8") }));

describe("the client core package boundary (#3356)", () => {
  it("imports only its own modules, the domain and Lingui, never React, Node or server packages", () => {
    const offenders = sources().flatMap(({ file, text }) =>
      [...text.matchAll(/(?:from|import)\s+"([^"]+)"/gu)]
        .map((match) => match[1] as string)
        .filter((specifier) => !allowed.some((pattern) => pattern.test(specifier)))
        .map((specifier) => `${file}: ${specifier}`),
    );

    expect(offenders).toEqual([]);
  });

  it("reads no browser-only global, so a phone host can load it", () => {
    const offenders = sources()
      // Comments may name the browser's document; only code counts.
      .filter(({ text }) => browserGlobals.test(text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gmu, "")))
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
  });
});
