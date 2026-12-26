import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

import { createContextSnapshot, type RequirementPriority } from "@draft-loop/domain";
import type { JsonObject } from "@draft-loop/providers";
import type { AccomplishmentLedger } from "@draft-loop/schemas/accomplishment-ledger";

import { promptTemplateVersion } from "./author-adjudication.js";
import { computeCvSelection } from "./cv-selection-compute.js";
import {
  entriesPerCheckCall,
  entryCheckSystemPrompt,
  maximumEntryRecheckCalls,
  readingsPerGroup,
} from "./cv-selection-entry-check.js";
import { defaultEmbeddingModelTier } from "./embedding-model-install.js";
import { environmentCredentialResolver, providerDataPolicy } from "./glm-provider-routing.js";
import { createProviderAdapter } from "./local-provider-adapter.js";
import { catalogModelPricing } from "./provider-model-pricing.js";
import { criticOutputBudget } from "./run-model-profiles.js";
import { openRunEmbedder, runEmbeddingModelRoot } from "./run-semantic-retrieval.js";

/*
 * `pnpm eval:selection`: selects from a frozen ledger for a job's weighted requirements with live
 * calls that read the whole list, and writes the selection as JSON and the kept entries as Markdown
 * the case-pack scorer reads, to a private folder. It prints counts only. Manual and paid; it never
 * runs in hosted CI.
 *
 *   pnpm eval:selection --pack pack.json --ledger ledger.json --requirements req.json \
 *     --out ~/eval/selection --cap-usd 0.5
 *   pnpm eval:case-pack pack.json ~/eval/selection/kept.md
 *
 * The requirements file is a list of { id, text, priority }. The role frame comes from the pack's
 * dated roles. The local embedder is used when installed, otherwise matching uses words only.
 */

const { values } = parseArgs({
  options: {
    pack: { type: "string" },
    ledger: { type: "string" },
    requirements: { type: "string" },
    out: { type: "string" },
    company: { type: "string", default: "anthropic" },
    model: { type: "string", default: "claude-haiku-5-5" },
    "cap-usd": { type: "string" },
  },
});
if (
  values.pack === undefined ||
  values.ledger === undefined ||
  values.requirements === undefined ||
  values.out === undefined
) {
  throw new Error(
    "Usage: pnpm eval:selection --pack <pack.json> --ledger <ledger.json> --requirements <req.json> --out <dir> --cap-usd <usd>",
  );
}
const capUsd = Number(values["cap-usd"]);
if (!(capUsd > 0)) throw new Error("--cap-usd must be above zero.");
const company = values.company as "anthropic" | "openai";
const modelId = values.model;

const pack = JSON.parse(readFileSync(resolve(values.pack), "utf8")) as {
  readonly roles: readonly {
    readonly id: string;
    readonly employer: string;
    readonly start: string;
    readonly end: string | null;
  }[];
};
const ledger = JSON.parse(readFileSync(resolve(values.ledger), "utf8")) as AccomplishmentLedger;
const requirements = JSON.parse(readFileSync(resolve(values.requirements), "utf8")) as {
  readonly id: string;
  readonly text: string;
  readonly priority: RequirementPriority;
}[];

const context = createContextSnapshot({
  id: "selection-check",
  workspaceId: "selection-check",
  createdAt: new Date().toISOString(),
  jobDescription: requirements.map(({ text }) => text).join("\n"),
  requirements: [...requirements],
  candidateInstructions: "",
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
      id: "ledger",
      path: "/eval/ledger.json",
      mediaType: "application/json",
      checksum: "a".repeat(64),
    },
  ],
  modelConfiguration: {
    author: {
      company: company === "anthropic" ? "openai" : "anthropic",
      modelId: company === "anthropic" ? "gpt-6.1-terra" : "claude-haiku-5-5",
      role: "author",
      promptTemplateVersion: promptTemplateVersion("author"),
    },
    critic: {
      company,
      modelId,
      role: "critic",
      promptTemplateVersion: promptTemplateVersion("critic"),
    },
    requireProviderDiversity: true,
  },
});
const selection = context.modelConfiguration.critic;
const pricing = catalogModelPricing(selection);
if (pricing === undefined) throw new Error(`No catalog price for ${company}:${modelId}.`);
const outputCap = criticOutputBudget(selection);
// A generous bound per call: a full group of entries of 1,200 characters with every requirement, at
// three characters a token, and a full output. The list is read in groups, each twice, then asked once more.
const requirementCharacters = requirements.reduce((sum, { text }) => sum + text.length + 40, 0);
const callBoundUsd =
  ((entriesPerCheckCall * 1_200 + entryCheckSystemPrompt.length + requirementCharacters) / 3 +
    1_000) *
    (pricing.inputUsdPerMillionTokens / 1_000_000) +
  outputCap * (pricing.outputUsdPerMillionTokens / 1_000_000);
const boundUsd =
  (Math.ceil(ledger.entries.length / entriesPerCheckCall) * readingsPerGroup +
    maximumEntryRecheckCalls) *
  callBoundUsd;
if (boundUsd > capUsd) {
  throw new Error(
    `The grading calls could cost US$${boundUsd.toFixed(2)}, above the US$${capUsd} cap.`,
  );
}

const authModes = { anthropic: "api-key", openai: "api-key" } as const;
const adapter = await createProviderAdapter(
  { retry: { maxRetries: 0 } },
  selection,
  true,
  environmentCredentialResolver,
  undefined,
  authModes,
);

const facts = pack.roles.flatMap((role) => [
  { id: `${role.id}-employer`, subjectId: role.id, category: "employer", value: role.employer },
  {
    id: `${role.id}-date`,
    subjectId: role.id,
    category: "date",
    value: `${role.start} - ${role.end ?? "present"}`,
  },
]) as Parameters<typeof computeCvSelection>[0]["facts"];

const opened = await openRunEmbedder({
  tier: defaultEmbeddingModelTier,
  modelRoot: runEmbeddingModelRoot(),
}).catch(() => ({ ok: false as const }));
process.stdout.write(
  `selection: ${company}:${modelId}, ${ledger.entries.length} entries, ${requirements.length} requirements, ${opened.ok ? "embedder" : "words only"}, cap US$${capUsd}\n`,
);
let spentUsd = 0;
const computed = await computeCvSelection({
  ledger,
  requirements,
  facts,
  createdAt: new Date().toISOString(),
  ...(opened.ok ? { embedder: opened.embedder } : { unavailableReason: "no-model" as const }),
  call: async (request) => {
    try {
      const response = await adapter.execute({
        contextSnapshotId: context.id,
        model: selection,
        ...request,
        maxOutputTokens: outputCap,
        dataPolicy: providerDataPolicy(company, true, authModes),
      });
      spentUsd += response.cost.estimatedUsd ?? callBoundUsd;
      return response as typeof response & { output: JsonObject };
    } catch (error) {
      spentUsd += callBoundUsd;
      throw error;
    }
  },
});

const items = computed.selection.items;
const count = (tier: string) => items.filter((item) => item.tier === tier).length;
const ungraded = items.some(({ reason }) => reason.includes("grading was unavailable"));
process.stdout.write(
  `selection: must-include ${count("must-include")}, should-include ${count("should-include")}, cut ${count("cut")}, unanswered requirements ${computed.selection.unansweredRequirementIds.length}${ungraded ? ", UNGRADED" : ""}\n`,
);

/** Kept entries under their role, one block each, as the case-pack scorer reads them. */
function keptMarkdown(): string {
  const kept = new Set(items.filter(({ tier }) => tier !== "cut").map(({ entryId }) => entryId));
  return pack.roles
    .map((role) => {
      const lines = ledger.entries
        .filter((entry) => entry.subjectId === role.id && kept.has(entry.id))
        .map((entry) =>
          [entry.action, entry.scale, entry.outcome, entry.consequence]
            .flatMap((field) =>
              field === null ? [] : [field.basis === "quoted" ? field.excerpt : field.value],
            )
            .join(" "),
        );
      const heading = `## ${role.employer} (${role.start} - ${role.end ?? "present"})`;
      return [heading, "", ...lines.map((line) => `- ${line}`)].join("\n");
    })
    .join("\n\n");
}

const out = resolve(values.out);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "selection.json"), `${JSON.stringify(computed.selection, null, 2)}\n`);
writeFileSync(join(out, "kept.md"), `${keptMarkdown()}\n`);
process.stdout.write(`selection: estimated US$${spentUsd.toFixed(4)}; wrote ${out}\n`);
