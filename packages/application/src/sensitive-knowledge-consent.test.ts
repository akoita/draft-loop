import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { canonicalProfileExcludedSensitivityTiers } from "./canonical-profile-sensitivity-filter.js";
import { CliUserError } from "./cli-user-error.js";
import { createTestKnowledge, openTestKnowledgeStore } from "./embedded-test-support.js";
import { runSensitivityExclusions } from "./run-sensitivity-exclusions.js";
import {
  excludedSensitivityTiersForConsent,
  excludedSensitivityTiersForWorkspace,
  readSensitiveKnowledgeConsent,
  sensitiveKnowledgeConsentFilename,
  sensitiveKnowledgeConsentInvalidMessage,
} from "./sensitive-knowledge-consent.js";
import { createSourceSensitivityService } from "./source-sensitivity-service.js";

const neverShareMarker = "alpha7731";
const neverShareLine = `Fictional salary history ${neverShareMarker} for the synthetic former employer.`;
const sensitiveMarker = "zeta4410";
const sensitiveLine = `Synthetic contact detail ${sensitiveMarker} about the fictional person.`;
const normalLine = "Maintained fictional service pipelines with careful reliability work.";

const markdown = [
  "# Fictional Candidate",
  "Opening line about platform engineering and reliable operations.",
  "",
  "## Experience",
  normalLine,
  "",
  "## Compensation",
  neverShareLine,
  "",
  "## Contact",
  sensitiveLine,
  "",
].join("\n");

describe("sensitive knowledge consent", () => {
  const directories: string[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(
      directories.splice(0).map((directory) => rm(directory, { force: true, recursive: true })),
    );
  });

  async function temporaryDirectory(prefix = "draft-loop-consent-"): Promise<string> {
    const directory = await mkdtemp(join(tmpdir(), prefix));
    directories.push(directory);
    return directory;
  }

  async function bareWorkspace(): Promise<string> {
    const root = await temporaryDirectory();
    await mkdir(join(root, ".draft-loop"), { recursive: true });
    await writeFile(join(root, ".draft-loop", "workspace.json"), "{}", "utf8");
    return root;
  }

  const consentFile = (root: string) =>
    join(root, ".draft-loop", sensitiveKnowledgeConsentFilename);

  describe("policy and file", () => {
    it("always excludes never-share and excludes sensitive unless consent is on", () => {
      expect([...excludedSensitivityTiersForConsent(false)].sort()).toEqual([
        "never-share",
        "sensitive",
      ]);
      expect([...excludedSensitivityTiersForConsent(true)]).toEqual(["never-share"]);
      expect(canonicalProfileExcludedSensitivityTiers).toEqual(
        excludedSensitivityTiersForConsent(false),
      );
    });

    it("treats a missing file as no consent", async () => {
      const root = await temporaryDirectory();
      await expect(readSensitiveKnowledgeConsent(root)).resolves.toEqual({
        allowSensitive: false,
        updatedAt: null,
      });
      expect([...(await excludedSensitivityTiersForWorkspace(root))].sort()).toEqual([
        "never-share",
        "sensitive",
      ]);
    });

    it.each([
      ["malformed JSON", "{not json"],
      ["an empty file", ""],
      ["an array", "[]"],
      ["a null value", "null"],
      [
        "an unknown schema version",
        '{"schemaVersion":2,"allowSensitive":true,"updatedAt":"2030-01-01T00:00:00.000Z"}',
      ],
      [
        "a non-boolean flag",
        '{"schemaVersion":1,"allowSensitive":"true","updatedAt":"2030-01-01T00:00:00.000Z"}',
      ],
      ["a missing timestamp", '{"schemaVersion":1,"allowSensitive":true}'],
      ["a bad timestamp", '{"schemaVersion":1,"allowSensitive":true,"updatedAt":"yesterday"}'],
      [
        "an unknown field",
        '{"schemaVersion":1,"allowSensitive":true,"updatedAt":"2030-01-01T00:00:00.000Z","x":1}',
      ],
    ])("fails closed with an error for %s", async (_label, content) => {
      const root = await bareWorkspace();
      await writeFile(consentFile(root), content, "utf8");
      const error = await readSensitiveKnowledgeConsent(root).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(CliUserError);
      expect((error as Error).message).toBe(sensitiveKnowledgeConsentInvalidMessage);
      await expect(excludedSensitivityTiersForWorkspace(root)).rejects.toBeInstanceOf(CliUserError);
    });

    it("fails closed when the consent path is not a readable file", async () => {
      const root = await bareWorkspace();
      await mkdir(consentFile(root));
      await expect(readSensitiveKnowledgeConsent(root)).rejects.toBeInstanceOf(CliUserError);
    });
  });

  describe("with a real knowledge base", () => {
    const knowledge = createTestKnowledge();
    const sensitivity = createSourceSensitivityService({ open: openTestKnowledgeStore });

    async function fixture() {
      const directory = await temporaryDirectory("draft-loop-consent-kb-");
      const storeRoot = join(directory, "store");
      const view = await knowledge.initializeStore({ storeRoot });
      const knowledgeBaseId = view.knowledgeBases[0]?.id ?? "";
      const sourcePath = join(directory, "history.md");
      await writeFile(sourcePath, markdown, "utf8");
      await knowledge.importKnowledgeSourceFile({ storeRoot, knowledgeBaseId, sourcePath });
      await sensitivity.addSensitivityRule({
        storeRoot,
        knowledgeBaseId,
        rule: { tier: "never-share", match: { kind: "heading-contains", text: "compensation" } },
      });
      await sensitivity.addSensitivityRule({
        storeRoot,
        knowledgeBaseId,
        rule: { tier: "sensitive", match: { kind: "heading-contains", text: "contact" } },
      });
      const selection = await knowledge.createKnowledgeSelectionSnapshot({
        selections: [{ storeRoot, knowledgeBaseId }],
      });
      const config = { candidateKnowledgeSelection: { entries: [{ storeRoot, knowledgeBaseId }] } };
      const context = { candidateKnowledgeSelection: selection };
      return { directory, storeRoot, knowledgeBaseId, selection, config, context };
    }

    it("stops the run setup on a corrupt consent file and skips the file without a selection", async () => {
      const subject = await fixture();
      const root = await bareWorkspace();
      await writeFile(consentFile(root), "{corrupt", "utf8");
      await expect(runSensitivityExclusions(root, subject.config, subject.context)).rejects.toThrow(
        sensitiveKnowledgeConsentInvalidMessage,
      );
      await expect(runSensitivityExclusions(root, {}, {})).resolves.toBeUndefined();
    });
  });
});
