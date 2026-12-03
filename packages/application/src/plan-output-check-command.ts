import process from "node:process";
import { parseArgs } from "node:util";

import { createContextSnapshot, type ScoredEvidenceChunk } from "@draft-loop/domain";
import { ProviderAdapterError } from "@draft-loop/providers";

import { createProviderApplicationPlanner, planOutputTokens } from "./application-plan-agent.js";
import { promptTemplateVersion } from "./author-adjudication.js";
import { environmentCredentialResolver, providerDataPolicy } from "./glm-provider-routing.js";
import { createProviderAdapter } from "./local-provider-adapter.js";
import { defaultModelProfileRegistry } from "./model-profiles.js";
import { planOutputCheckCase } from "./plan-output-check-case.js";
import { modelFacingContext } from "./provider-context.js";
import { catalogModelPricing } from "./provider-model-pricing.js";

/*
 * Manual, paid check of the application plan call's output size (#3390). It sends a fictional
 * job and a large fictional evidence set to the writer's plan call, once without a model profile
 * and once with one, and prints each call's output tokens and whether it stopped at its cap.
 * Never runs in hosted CI; it needs the owner's go and a named cap.
 */

const { values } = parseArgs({
  options: {
    company: { type: "string", default: "anthropic" },
    model: { type: "string", default: "claude-haiku-5-5" },
    profile: { type: "string", default: "economy-anthropic-author@5" },
    arms: { type: "string", default: "no-profile,profile" },
    repetitions: { type: "string", default: "2" },
    "cap-usd": { type: "string" },
  },
});

const capUsd = Number(values["cap-usd"]);
if (!(capUsd > 0)) throw new Error("--cap-usd must be above zero.");
const repetitions = Number(values.repetitions);
if (!Number.isInteger(repetitions) || repetitions < 1) {
  throw new Error("--repetitions must be a whole number above zero.");
}
const arms = values.arms.split(",");
for (const arm of arms) {
  if (arm !== "no-profile" && arm !== "profile") {
    throw new Error("--arms takes no-profile, profile or both.");
  }
}
const [profileId, profileVersion] = values.profile.split("@");
const profile = defaultModelProfileRegistry.resolve(
  profileId ?? "",
  Number(profileVersion),
  "author",
);
const company = values.company as "anthropic";
const modelId = values.model;
if (profile.provider !== company || profile.modelId !== modelId) {
  throw new Error(`${values.profile} is for ${profile.provider}:${profile.modelId}.`);
}

const { jobDescription, requirements, evidence } = planOutputCheckCase;
const evidenceCharacters = evidence.reduce((sum, { text }) => sum + text.length, 0);

function contextFor(withProfile: boolean) {
  return createContextSnapshot({
    id: "plan-output-check",
    workspaceId: "plan-output-check",
    createdAt: new Date().toISOString(),
    jobDescription,
    requirements: [...requirements],
    candidateInstructions: "Use concise, evidence-backed language.",
    language: "en",
    outputConstraints: { format: "markdown", maxWords: 800, requiredSections: ["Summary"] },
    truthfulnessPolicy: "Do not add unsupported claims.",
    readinessRubric: {
      relevance: 0.8,
      evidence: 0.8,
      accuracy: 0.8,
      differentiation: 0.8,
      clarity: 0.8,
      format: 0.8,
      credibility: 0.8,
    },
    evidenceManifest: [
      {
        id: "source-1",
        path: "/fictional/career-notes.md",
        mediaType: "text/markdown",
        checksum: "a".repeat(64),
      },
    ],
    modelConfiguration: {
      author: {
        company,
        modelId,
        role: "author",
        promptTemplateVersion: promptTemplateVersion("author"),
        ...(withProfile ? { profile } : {}),
      },
      critic: {
        company: "openai",
        modelId: "gpt-6.1-terra",
        role: "critic",
        promptTemplateVersion: promptTemplateVersion("critic"),
      },
      requireProviderDiversity: true,
    },
  });
}

const chunks: ScoredEvidenceChunk[] = evidence.map(({ id, text }, ordinal) => ({
  id,
  workspaceId: "plan-output-check",
  sourceId: "source-1",
  ordinal,
  lineStart: ordinal * 3 + 1,
  lineEnd: ordinal * 3 + 2,
  checksum: "a".repeat(64),
  text,
  rank: ordinal,
}));

let spentUsd = 0;
const authModes = { anthropic: "api-key", openai: "api-key" } as const;

async function planOnce(arm: string, repetition: number): Promise<void> {
  const context = contextFor(arm === "profile");
  const selection = context.modelConfiguration.author;
  const cap = selection.profile?.runtime.maxOutputTokens ?? planOutputTokens;
  const pricing = catalogModelPricing(selection);
  if (pricing === undefined) throw new Error(`No catalog price for ${company}:${modelId}.`);
  // A generous bound: the evidence and prompts at three characters a token, and a full output.
  const boundUsd =
    ((evidenceCharacters / 3 + 12_000) * pricing.inputUsdPerMillionTokens +
      cap * pricing.outputUsdPerMillionTokens) /
    1_000_000;
  if (spentUsd + boundUsd > capUsd) {
    throw new Error(
      `The next call could cost US$${boundUsd.toFixed(2)}; US$${spentUsd.toFixed(4)} of the US$${capUsd} cap is spent.`,
    );
  }
  const planner = createProviderApplicationPlanner({
    promptContext: modelFacingContext(context),
    dataPolicy: (provider) => providerDataPolicy(provider, true, authModes),
    createAdapter: (provider, model, role) =>
      createProviderAdapter(
        // One attempt: a retry of a capped call would be billed again and say nothing new.
        { retry: { maxRetries: 0 } },
        { ...context.modelConfiguration[role], company: provider as "anthropic", modelId: model },
        true,
        environmentCredentialResolver,
        undefined,
        authModes,
      ),
    author: { company, modelId },
    critic: { company: "openai", modelId: "gpt-6.1-terra" },
    userError: (message) => new Error(message),
  });
  const label = `${arm} ${repetition}/${repetitions} (cap ${cap} tokens)`;
  try {
    const execution = await planner.plan({
      executionId: `plan-output-check:${arm}:${repetition}`,
      runId: `plan-output-check-${arm}-${repetition}`,
      context,
      retrievedEvidence: chunks,
    });
    spentUsd += execution.estimatedUsd ?? boundUsd;
    const plan = JSON.stringify(execution.output);
    process.stdout.write(
      `${label}: completed, ${execution.outputTokens} output tokens, plan ${plan.length} characters, US$${(execution.estimatedUsd ?? 0).toFixed(4)}\n`,
    );
  } catch (error) {
    if (!(error instanceof ProviderAdapterError)) throw error;
    spentUsd += error.billed?.cost.estimatedUsd ?? boundUsd;
    const reason = error.diagnostics.map(({ code }) => code).join(",") || "none";
    process.stdout.write(
      `${label}: failed (${error.code}; ${reason}), ${error.billed?.usage.outputTokens ?? "unknown"} output tokens billed\n`,
    );
  }
}

process.stdout.write(
  `plan output: ${company}:${modelId}, ${chunks.length} evidence items (${evidenceCharacters} characters), ${requirements.length} requirements, cap US$${capUsd}\n`,
);
for (const arm of arms) {
  for (let repetition = 1; repetition <= repetitions; repetition += 1) {
    await planOnce(arm, repetition);
  }
}
process.stdout.write(`plan output: estimated US$${spentUsd.toFixed(4)}\n`);
