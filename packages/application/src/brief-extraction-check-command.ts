import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

import { briefExtractionCheckCases } from "./brief-extraction-check-case.js";
import { type BriefCoverageEntry, responsibilityCoverage } from "./brief-extraction-coverage.js";
import { economyDefaultModelPair } from "./default-model-selection.js";
import { opportunityExtractionMaxOutputTokens } from "./glm-provider-routing.js";
import {
  createProviderOpportunityExtractionPort,
  opportunityExtractionPromptVersion,
} from "./local-extraction-ports.js";
import {
  type OpportunityExtractionPort,
  processOpportunityExtraction,
} from "./opportunity-extraction.js";
import { catalogModelPricing } from "./provider-model-pricing.js";

/*
 * `pnpm eval:brief-extraction` (#3387): extracts a brief from a fictional nine-responsibility
 * posting on a live model, several times, and reports which listed responsibilities each brief
 * leaves out. Manual and paid; it never runs in hosted CI. It sends only the fictional posting.
 *
 *   pnpm eval:brief-extraction --case long --repetitions 5 --cap-usd 0.25 --out ~/draft-loop-eval/brief
 *
 * The command refuses to start when the calls could cost more than the cap at the model's catalog
 * price, and exits 1 when a call fails, or a brief leaves a listed responsibility out or states one
 * the posting lacks. Each line also reports the job reading (#3489).
 */

const { values } = parseArgs({
  options: {
    company: { type: "string" },
    model: { type: "string" },
    case: { type: "string", default: "long" },
    repetitions: { type: "string", default: "5" },
    "cap-usd": { type: "string", default: "0.25" },
    out: { type: "string" },
  },
});

const defaults = economyDefaultModelPair().author;
const company = values.company ?? defaults.company;
const modelId = values.model ?? defaults.model;
const repetitions = Number(values.repetitions);
const capUsd = Number(values["cap-usd"]);
if (!Number.isInteger(repetitions) || repetitions < 1)
  throw new Error("--repetitions must be 1 or more.");
if (!(capUsd > 0)) throw new Error("--cap-usd must be above zero.");
if (!Object.hasOwn(briefExtractionCheckCases, values.case)) {
  throw new Error(`--case must be one of: ${Object.keys(briefExtractionCheckCases).join(", ")}.`);
}
const { text, responsibilities } =
  briefExtractionCheckCases[values.case as keyof typeof briefExtractionCheckCases];

const pricing = catalogModelPricing({
  company,
  modelId,
  role: "author",
  promptTemplateVersion: opportunityExtractionPromptVersion,
});
if (pricing === undefined) throw new Error(`No catalog price for ${company}:${modelId}.`);
// A generous bound: the posting and the output schema at three characters a token, and a full
// output budget.
const boundUsd =
  ((text.length / 3 + 4_000) * pricing.inputUsdPerMillionTokens +
    opportunityExtractionMaxOutputTokens(company) * pricing.outputUsdPerMillionTokens) /
  1_000_000;
if (boundUsd * repetitions > capUsd) {
  throw new Error(
    `${repetitions} calls could cost US$${(boundUsd * repetitions).toFixed(2)}, above the US$${capUsd} cap.`,
  );
}

let spentUsd = 0;
let lastError: unknown;
let readingFailure: string | undefined;
// The extraction turns any failure into an issue; keep the provider's error to say why.
function checkedPort(): OpportunityExtractionPort {
  const providerPort = createProviderOpportunityExtractionPort(
    { authorCompany: company, authorModel: modelId },
    {
      allowProviderData: true,
      onReadingFailure: (error) => {
        readingFailure = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      },
      providerClientFactories: {
        meter: (call) => {
          spentUsd += call.estimatedUsd ?? boundUsd;
        },
      },
    },
  );
  return {
    extract: async (request) => {
      try {
        return await providerPort.extract(request);
      } catch (error) {
        lastError = error;
        throw error;
      }
    },
  };
}
const out = values.out === undefined ? undefined : resolve(values.out);
if (out !== undefined) mkdirSync(out, { recursive: true });

process.stdout.write(
  `brief extraction: ${company}:${modelId}, case ${values.case}, ${repetitions} calls, cap US$${capUsd}\n`,
);
let failures = 0;
let failedCalls = 0;
const port = checkedPort();
for (let index = 1; index <= repetitions; index += 1) {
  lastError = undefined;
  readingFailure = undefined;
  const result = await processOpportunityExtraction(port, {
    operationId: `brief-extraction-check-${index}`,
    sources: [
      {
        id: "job-posting",
        classification: "job-posting",
        status: "available",
        mediaType: "text/plain",
        checksum: createHash("sha256").update(text, "utf8").digest("hex"),
        text,
      },
    ],
  });
  if (out !== undefined) {
    writeFileSync(
      join(out, `${opportunityExtractionPromptVersion}-${index}.json`),
      `${JSON.stringify(result, null, 2)}\n`,
    );
  }
  // An acknowledged extraction-failure is a dropped job reading, not a failed call.
  if (
    result.issues.some(({ code, status }) => code === "extraction-failure" && status === "open")
  ) {
    failedCalls += 1;
    const reason =
      lastError instanceof Error
        ? `${lastError.name}: ${lastError.message}`
        : "the model's answer did not fit the extraction schema";
    process.stdout.write(
      `${opportunityExtractionPromptVersion} call ${index}: the extraction failed (${reason}); stopping\n`,
    );
    break;
  }
  const entries: BriefCoverageEntry[] = [
    ...result.responsibilities.map(({ text: entryText, excerpt }) => ({
      kind: "responsibility" as const,
      text: entryText,
      ...(excerpt === undefined ? {} : { excerpt }),
    })),
    ...result.requirements.map(({ text: entryText, excerpt }) => ({
      kind: "requirement" as const,
      text: entryText,
      ...(excerpt === undefined ? {} : { excerpt }),
    })),
  ];
  const coverage = responsibilityCoverage(text, responsibilities, entries);
  if (!coverage.ok) failures += 1;
  const byQuote = coverage.accounted.filter(({ by }) => by === "quote").length;
  const asRequirement = coverage.accounted.filter(
    ({ entryKind }) => entryKind === "requirement",
  ).length;
  const report = [
    `${opportunityExtractionPromptVersion} call ${index}: ${result.responsibilities.length} responsibilities, ${result.requirements.length} requirements, ${result.priorities.length} priorities`,
    `accounted ${coverage.accounted.length} of ${responsibilities.length} (${byQuote} by quote only, ${asRequirement} as requirements)`,
    `left out: ${coverage.unaccounted.join(", ") || "none"}`,
    `not in the posting: ${coverage.unsupported.length}`,
    `job reading: ${
      result.jobReading === undefined
        ? (result.issues.find(({ status }) => status === "acknowledged")?.message ??
          (readingFailure === undefined ? "none asked" : `call failed (${readingFailure})`))
        : `${result.jobReading.sentences.length} sentences classed, ${result.jobReading.requirementReasons.length} reasons, mission ${result.jobReading.mission.basis}`
    }`,
  ];
  process.stdout.write(`${report.join("; ")}\n`);
}
process.stdout.write(
  `${opportunityExtractionPromptVersion}: ${failures} of ${repetitions} briefs failed the check\n`,
);
process.stdout.write(
  `brief extraction: ${failedCalls} calls failed; estimated US$${spentUsd.toFixed(4)}\n`,
);
if (failures > 0 || failedCalls > 0) process.exitCode = 1;
