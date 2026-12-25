import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ContextSnapshot } from "@draft-loop/domain";
import { buildApplicationReadinessStoppingDecision } from "@draft-loop/orchestrator";
import type { UserSessionProcessRunner } from "@draft-loop/providers";
import { openSqliteStorage } from "@draft-loop/storage";
import { expect, it, vi } from "vitest";

import { createAuthorAdjudicationPrompt } from "./author-adjudication.js";
import { fullDraftInstructions } from "./author-completeness-prompts.js";
import {
  coherentStatementInstructions,
  singleStatementInstructions,
} from "./author-fact-prompts.js";
import { pageTargetLengthInstructions } from "./author-length-prompts.js";
import { withoutPrecedence } from "./author-single-limit-prompts.js";
import { createCriticAdjudicationPrompt } from "./critic-adjudication.js";
import { namedHeaderStatementInstructions } from "./header-and-summary-prompts.js";
import { createLocalApplicationDriver } from "./local.js";
import { authorEvidenceReferenceTableInstructions } from "./provider-artifact-input.js";

// Lets a test record a run exactly as an older build did, then resume it with
// the current build.
const recordedPromptVersions = vi.hoisted(() => ({
  author: undefined as string | undefined,
  critic: undefined as string | undefined,
}));

vi.mock("./author-adjudication.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./author-adjudication.js")>();
  return {
    ...actual,
    promptTemplateVersion: (role: "author" | "critic") =>
      recordedPromptVersions[role] ?? actual.promptTemplateVersion(role),
  };
});

const structuredFieldInstruction = "For heading lines (role, organisation, location, dates)";
const claimText = "Built local-first TypeScript tools with deterministic testing.";
const criticSystemInstructionsPrefix = "System instructions:\n";
const criticInputSeparator = "\n\nInput JSON:\n";

async function contextModels(root: string, contextSnapshotId: string) {
  const storage = openSqliteStorage(join(root, ".draft-loop", "history.sqlite"));
  try {
    const context = await storage.getContextSnapshot(contextSnapshotId);
    if (!context) throw new Error("Missing context");
    return context.payload as unknown as ContextSnapshot;
  } finally {
    await storage.close();
  }
}

it.each([
  { recorded: "cli-author-v1", structuredGuidance: false, budget: 8_192 },
  { recorded: "cli-author-v2", structuredGuidance: true, budget: 8_192 },
  { recorded: "cli-author-v3", structuredGuidance: true, budget: 16_384 },
  { recorded: "cli-author-v4", structuredGuidance: true, budget: 32_768 },
  { recorded: "cli-author-v5", structuredGuidance: true, budget: 32_768 },
  { recorded: "cli-author-v6", structuredGuidance: true, budget: 32_768 },
  { recorded: "cli-author-v7", structuredGuidance: true, budget: 32_768 },
  // v10 and later try a block-level patch before falling back to the full revision.
  { recorded: "cli-author-v11", structuredGuidance: true, budget: 32_768, patchFirst: true },
  { recorded: "cli-author-v12", structuredGuidance: true, budget: 32_768, patchFirst: true },
  { recorded: "cli-author-v13", structuredGuidance: true, budget: 32_768, patchFirst: true },
  { recorded: "cli-author-v14", structuredGuidance: true, budget: 32_768, patchFirst: true },
  { recorded: "cli-author-v15", structuredGuidance: true, budget: 32_768, patchFirst: true },
  { recorded: "cli-author-v16", structuredGuidance: true, budget: 32_768, patchFirst: true },
])(
  "resumes a $recorded run with its prompt and $budget-token budget while new runs record cli-author-v28",
  async ({ recorded, structuredGuidance, budget, patchFirst }) => {
    const resumedCalls = patchFirst === true ? 3 : 2;
    const root = await mkdtemp(join(tmpdir(), "author-prompt-version-"));
    const output: string[] = [];
    const io = { write: (line: string) => void output.push(line) };
    const systemPrompts: string[] = [];
    const criticSystemPrompts: string[] = [];
    const budgets: { env: string | undefined; input: unknown }[] = [];
    const author: UserSessionProcessRunner = vi.fn(async (_command, args, options) => {
      systemPrompts.push(args[args.indexOf("--system-prompt") + 1] ?? "");
      const input = JSON.parse(options.stdin) as {
        retrievedEvidence: { id: string; text: string }[];
        outputBudget: unknown;
      };
      budgets.push({ env: options.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS, input: input.outputBudget });
      const id = input.retrievedEvidence.find((chunk) =>
        chunk.text.includes("Built local-first"),
      )?.id;
      if (!id) throw new Error("Missing selected evidence");
      return {
        exitCode: 0,
        stderr: "",
        stdout: JSON.stringify({
          type: "result",
          subtype: "success",
          is_error: false,
          session_id: `author-${systemPrompts.length}`,
          usage: { input_tokens: 100, output_tokens: 200 },
          structured_output: {
            sections: [
              {
                title: "Summary",
                kind: "summary",
                blocks: [
                  {
                    type: "paragraph",
                    text: claimText,
                    claims: [{ text: claimText, substantive: true, evidenceChunkIds: [id] }],
                  },
                ],
              },
            ],
          },
        }),
      };
    });
    const critic = vi.fn<UserSessionProcessRunner>(async (_command, args, options) => {
      const separatorIndex = options.stdin.indexOf(criticInputSeparator);
      criticSystemPrompts.push(
        separatorIndex < 0
          ? options.stdin
          : options.stdin.slice(0, separatorIndex + criticInputSeparator.length),
      );
      const outputPath = args[args.indexOf("--output-last-message") + 1];
      if (!outputPath) throw new Error("Missing output path");
      await writeFile(outputPath, JSON.stringify({ findings: [] }));
      return {
        exitCode: 0,
        stderr: "",
        stdout: [
          JSON.stringify({ type: "thread.started", thread_id: "critic-thread" }),
          JSON.stringify({
            type: "turn.completed",
            usage: { input_tokens: 100, output_tokens: 10 },
          }),
        ].join("\n"),
      };
    });
    const driver = createLocalApplicationDriver({
      applicationPlan: false,
      providerAuthModeConfiguration: { anthropic: "user-session", openai: "user-session" },
      userSessionRunners: { anthropic: author, openai: critic },
    });
    try {
      await mkdir(join(root, "evidence"));
      await writeFile(join(root, "job.md"), "TypeScript tools");
      await writeFile(
        join(root, "evidence", "resume.md"),
        `## Transition - June 2005 to December 2006\n\n${claimText}`,
      );
      await driver.initialize(
        { root, jobDescription: "job.md", sources: "evidence", maxRounds: 2 },
        io,
      );

      recordedPromptVersions.author = recorded;
      recordedPromptVersions.critic = "cli-critic-v1";
      const initial = await driver.start({ root, allowProviderData: true }, io);
      recordedPromptVersions.author = undefined;
      recordedPromptVersions.critic = undefined;
      expect(initial.state, JSON.stringify(initial.lastError)).toBe("awaiting-approval");
      if (!initial.artifact) throw new Error("Missing first artifact");
      const legacy = await contextModels(root, initial.contextSnapshotId);
      expect(legacy.modelConfiguration.author.promptTemplateVersion).toBe(recorded);
      expect(legacy.modelConfiguration.critic.promptTemplateVersion).toBe("cli-critic-v1");
      expect(criticSystemPrompts[0]).toBe(
        `${criticSystemInstructionsPrefix}${createCriticAdjudicationPrompt("cli-critic-v1")}${criticInputSeparator}`,
      );

      const report = buildApplicationReadinessStoppingDecision({
        artifact: initial.artifact,
        context: legacy,
        critiqueFindings: [
          {
            id: "concise",
            code: "concise",
            category: "quality",
            severity: "warning",
            message: "Shorten redundant wording without losing the supported achievement.",
          },
        ],
        round: initial.round,
        budget: initial.budget,
        priorScoreHistory: initial.scoreHistory,
        createdAt: initial.updatedAt,
      }).report;
      if (!driver.requestAdjudicatedRevision) throw new Error("Missing staging contract");
      await driver.requestAdjudicatedRevision(
        {
          root,
          runId: initial.runId,
          report,
          decisions: report.findings.map((finding) => ({
            findingId: finding.id,
            disposition: finding.code === "concise" ? "accept" : "nuance",
            rationale: "Shorten wording; preserve supported facts and evidence.",
          })),
        },
        io,
      );

      const resumed = await driver.resume(
        { root, runId: initial.runId, allowProviderData: true },
        io,
      );

      expect(resumed.state, JSON.stringify(resumed.lastError)).toBe("awaiting-approval");
      expect(resumed.lastError ?? null).toBeNull();
      expect(resumed.artifact?.version).toBe(2);
      expect(output.join("\n")).not.toContain("provider.failed");
      expect(output.join("\n")).not.toContain("provider-error");
      expect(systemPrompts).toHaveLength(resumedCalls);
      // The versioned template and its budget remain pinned; the wire codec adds
      // the same decoding instructions independently of the stored prompt version.
      const pending = {} as Parameters<typeof createAuthorAdjudicationPrompt>[1];
      expect(systemPrompts[0]).toBe(
        `${createAuthorAdjudicationPrompt(recorded, undefined).systemPrompt}\n\n${authorEvidenceReferenceTableInstructions}`,
      );
      expect(systemPrompts[resumedCalls - 1]).toBe(
        `${createAuthorAdjudicationPrompt(recorded, pending).systemPrompt}\n\n${authorEvidenceReferenceTableInstructions}`,
      );
      expect(systemPrompts[resumedCalls - 1]).toContain("This is an adjudicated revision.");
      expect(criticSystemPrompts[1]).toBe(
        `${criticSystemInstructionsPrefix}${createCriticAdjudicationPrompt("cli-critic-v1")}${criticInputSeparator}`,
      );
      for (const systemPrompt of systemPrompts) {
        expect(systemPrompt.includes(structuredFieldInstruction)).toBe(structuredGuidance);
        expect(systemPrompt).toContain(
          `maximum generated output for this request is ${budget} tokens`,
        );
      }
      expect(budgets).toEqual(
        Array.from({ length: resumedCalls }, () => ({
          env: String(budget),
          input: { maxOutputTokens: budget },
        })),
      );

      const fresh = await driver.start({ root, allowProviderData: true }, io);
      expect(fresh.state, JSON.stringify(fresh.lastError)).toBe("awaiting-approval");
      const current = await contextModels(root, fresh.contextSnapshotId);
      expect(current.modelConfiguration.author.promptTemplateVersion).toBe("cli-author-v28");
      expect(current.modelConfiguration.critic.promptTemplateVersion).toBe("cli-critic-v13");
      expect(systemPrompts).toHaveLength(resumedCalls + 1);
      expect(systemPrompts[resumedCalls]).toBe(
        `${createAuthorAdjudicationPrompt("cli-author-v28", undefined).systemPrompt}\n\n${authorEvidenceReferenceTableInstructions}`,
      );
      expect(systemPrompts[resumedCalls]).toContain(
        "Bullet markers should be several lines apart; never stack short bullets.",
      );
      expect(systemPrompts[resumedCalls]).toContain("paragraph blocks of the form `Label: items`");
      expect(systemPrompts[resumedCalls]).toContain("never a fragment copied from a source");
      expect(systemPrompts[resumedCalls]).toContain(
        withoutPrecedence(pageTargetLengthInstructions),
      );
      expect(systemPrompts[resumedCalls]).toContain(withoutPrecedence(singleStatementInstructions));
      // v22 keeps v16's statement rules with its own header rule (#3296).
      expect(systemPrompts[resumedCalls]).toContain(
        withoutPrecedence(namedHeaderStatementInstructions(coherentStatementInstructions)),
      );
      // v25 states the two-page bullet total once, without v17's pointer to the earlier counts.
      expect(systemPrompts[resumedCalls]).toContain(
        withoutPrecedence(fullDraftInstructions).replace(
          "use the upper end of the counts above, ",
          "",
        ),
      );
      // A resumed earlier run keeps its exact prompt, without the v17 full-draft guidance.
      expect(systemPrompts[0]).not.toContain(fullDraftInstructions);
      expect(systemPrompts[0]).toContain("Shorten wording and avoid redundant claims");
      expect(systemPrompts[resumedCalls]).toContain(structuredFieldInstruction);
      expect(systemPrompts[resumedCalls]).toContain(
        "word order or grouping may vary only when every whole-word component",
      );
      expect(systemPrompts[resumedCalls]).toContain("write concise professional CV language");
      expect(systemPrompts[resumedCalls]).toContain(
        "maximum generated output for this request is 32768 tokens",
      );
      expect(budgets[resumedCalls]).toEqual({ env: "32768", input: { maxOutputTokens: 32_768 } });
      expect(criticSystemPrompts[2]).toBe(
        `${criticSystemInstructionsPrefix}${createCriticAdjudicationPrompt("cli-critic-v13")}${criticInputSeparator}`,
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
