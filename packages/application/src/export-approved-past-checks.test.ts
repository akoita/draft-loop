import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CliUserError } from "./cli-user-error.js";
import { createTestApplicationDriver } from "./embedded-test-support.js";
import { previewRunExport } from "./export-preview.js";

const silent = { write: () => undefined };

/** A fixture workspace whose configuration requires a section its drafts never have. */
async function workspaceMissingASection(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "draft-loop-export-past-checks-"));
  await mkdir(join(root, "evidence"));
  await writeFile(join(root, "job.md"), "TypeScript engineer");
  await writeFile(join(root, "evidence", "resume.md"), "Built TypeScript tools.");
  await createTestApplicationDriver().initialize(
    { root, jobDescription: "job.md", sources: "evidence", fixtureMode: true, maxRounds: 3 },
    silent,
  );
  const configPath = join(root, ".draft-loop", "workspace.json");
  const config = JSON.parse(await readFile(configPath, "utf8")) as {
    requiredSections: string[];
  };
  config.requiredSections = [...config.requiredSections, "Certifications"];
  await writeFile(configPath, JSON.stringify(config));
  return root;
}

describe("exporting a draft approved past the final CV checks", () => {
  it("renders the approved draft although it lacks a required section", async () => {
    const root = await workspaceMissingASection();
    try {
      const driver = createTestApplicationDriver();
      const started = await driver.start({ root, allowProviderData: false }, silent);
      const approved = await driver.lifecycle(
        {
          root,
          runId: started.runId,
          action: "approve",
          readinessOverrideRationale: "I have no certifications to list.",
        },
        silent,
      );
      expect(approved.state).toBe("approved");

      for (const format of ["markdown", "pdf"] as const) {
        const preview = await previewRunExport({ root, runId: started.runId, format });
        expect(preview.content.byteLength).toBeGreaterThan(0);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("refuses, as the person's refusal, a draft approved without passing the export checks", async () => {
    const root = await workspaceMissingASection();
    try {
      const driver = createTestApplicationDriver();
      const started = await driver.start({ root, allowProviderData: false }, silent);
      await driver.lifecycle(
        { root, runId: started.runId, action: "approve", readinessOverrideRationale: "Fixture." },
        silent,
      );
      // A word limit set after the approval still applies: the export names the failed check.
      const configPath = join(root, ".draft-loop", "workspace.json");
      const config = JSON.parse(await readFile(configPath, "utf8")) as { maxWords?: number };
      config.maxWords = 1;
      await writeFile(configPath, JSON.stringify(config));

      const refusal = previewRunExport({ root, runId: started.runId, format: "markdown" });
      await expect(refusal).rejects.toBeInstanceOf(CliUserError);
      await expect(refusal).rejects.toThrow(
        "The approved draft cannot be exported (max-words-exceeded).",
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
