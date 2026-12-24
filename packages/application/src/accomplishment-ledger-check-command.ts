import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

import type { CanonicalCandidateProfileFact } from "@draft-loop/schemas";
import type { AccomplishmentLedger } from "@draft-loop/schemas/accomplishment-ledger";

import { deriveAccomplishmentLedger } from "./accomplishment-ledger-derivation.js";
import {
  accomplishmentLedgerMaxOutputTokens,
  accomplishmentLedgerPromptVersion,
  createProviderAccomplishmentLedgerExtractionPort,
} from "./accomplishment-ledger-extraction-port.js";
import { economyDefaultModelPair } from "./default-model-selection.js";
import { catalogModelPricing } from "./provider-model-pricing.js";

/*
 * `pnpm eval:ledger` (#3506): builds an accomplishment ledger from a case pack's frozen evidence
 * on a live model and writes it, as JSON and as Markdown the case-pack scorer reads, to a
 * private folder. It prints counts only. Manual and paid; it never runs in hosted CI.
 *
 *   pnpm eval:ledger --pack pack.json --evidence evidence.md --out ~/eval/ledger --cap-usd 1
 *   pnpm eval:case-pack pack.json ~/eval/ledger/ledger.md
 *
 * The profile is the pack's dated roles only (employer and dates per role), so the ledger is
 * measured on what the evidence says, not on an earlier extraction. The command refuses to
 * start when the call could cost more than the cap at the model's catalog price.
 */

const { values } = parseArgs({
  options: {
    pack: { type: "string" },
    evidence: { type: "string" },
    out: { type: "string" },
    company: { type: "string" },
    model: { type: "string" },
    "cap-usd": { type: "string", default: "1" },
  },
});
if (values.pack === undefined || values.evidence === undefined || values.out === undefined) {
  throw new Error("Usage: pnpm eval:ledger --pack <pack.json> --evidence <file> --out <dir>");
}
const defaults = economyDefaultModelPair().author;
const company = (values.company ?? defaults.company) as typeof defaults.company;
const modelId = values.model ?? defaults.model;
const capUsd = Number(values["cap-usd"]);
if (!(capUsd > 0)) throw new Error("--cap-usd must be above zero.");

const pack = JSON.parse(readFileSync(resolve(values.pack), "utf8")) as {
  readonly roles: readonly {
    readonly id: string;
    readonly employer: string;
    readonly start: string;
    readonly end: string | null;
  }[];
};
const evidence = readFileSync(resolve(values.evidence), "utf8");

const pricing = catalogModelPricing({
  company,
  modelId,
  role: "author",
  promptTemplateVersion: accomplishmentLedgerPromptVersion,
});
if (pricing === undefined) throw new Error(`No catalog price for ${company}:${modelId}.`);
const boundUsd =
  ((evidence.length / 3 + 6_000) * pricing.inputUsdPerMillionTokens +
    accomplishmentLedgerMaxOutputTokens * pricing.outputUsdPerMillionTokens) /
  1_000_000;
// One call per role.
const worstUsd = boundUsd * pack.roles.length;
if (worstUsd > capUsd) {
  throw new Error(
    `${pack.roles.length} calls could cost US$${worstUsd.toFixed(2)}, above the US$${capUsd} cap.`,
  );
}

const reference = {
  storeId: "eval",
  knowledgeBaseId: "eval",
  sourceId: "evidence",
  versionId: "frozen",
  kind: "candidate-provided",
} as const;
const facts = pack.roles.flatMap((role) => {
  const fact = (field: string, category: string, value: string) =>
    ({
      id: `${role.id}-${field}`,
      category,
      subjectId: role.id,
      field,
      value,
      provenance: [reference],
    }) as CanonicalCandidateProfileFact;
  return [
    fact("employer", "employer", role.employer),
    fact("start", "date", role.start),
    ...(role.end === null ? [] : [fact("end", "date", role.end)]),
  ];
});

let spentUsd = 0;
const port = createProviderAccomplishmentLedgerExtractionPort(
  { authorCompany: company, authorModel: modelId } as Parameters<
    typeof createProviderAccomplishmentLedgerExtractionPort
  >[0],
  {
    allowProviderData: true,
    providerClientFactories: {
      meter: (call) => {
        spentUsd += call.estimatedUsd ?? boundUsd;
      },
    },
  },
);
process.stdout.write(`ledger: ${company}:${modelId}, cap US$${capUsd}\n`);
const started = Date.now();
const { ledger, notes } = await deriveAccomplishmentLedger(
  {
    operationId: "ledger-check",
    ledgerId: "ledger-check",
    version: 1,
    createdAt: new Date().toISOString(),
    profile: { id: "eval-profile", version: 1, checksum: "0".repeat(64), facts },
    sources: [{ reference, text: evidence }],
  },
  port,
);

/** One block per entry under its role, so the scorer matches an accomplishment within it. */
function ledgerMarkdown(value: AccomplishmentLedger): string {
  return pack.roles
    .map((role) => {
      const lines = value.entries
        .filter((entry) => entry.subjectId === role.id)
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
writeFileSync(join(out, "ledger.json"), `${JSON.stringify(ledger, null, 2)}\n`);
writeFileSync(join(out, "ledger.md"), `${ledgerMarkdown(ledger)}\n`);

const fields = ledger.entries.flatMap((entry) =>
  [entry.action, entry.part, entry.scale, entry.outcome, entry.consequence, ...entry.skills].filter(
    (field) => field !== null,
  ),
);
const quoted = fields.filter((field) => field.basis === "quoted").length;
const strengths = ["measured-outcome", "stated-outcome", "activity-only"].map(
  (strength) =>
    `${strength}=${ledger.entries.filter((entry) => entry.strength === strength).length}`,
);
const perRole = pack.roles.map(
  (role) => `${role.id}=${ledger.entries.filter((entry) => entry.subjectId === role.id).length}`,
);
process.stdout.write(
  [
    `entries ${ledger.entries.length} (proposed ${notes.proposedEntries}, dropped ${notes.droppedEntries}, repeated ${notes.repeatedEntries})`,
    `per role ${perRole.join(" ")}`,
    `fields ${fields.length}, quoted ${quoted}, inferred ${fields.length - quoted}`,
    `quotes turned into inferences ${notes.quotesInferred}, fields dropped ${notes.fieldsDropped}`,
    `strength ${strengths.join(" ")}`,
    `patterns ${ledger.patterns.length} (dropped ${notes.droppedPatterns})`,
    `spent about US$${spentUsd.toFixed(3)} in ${((Date.now() - started) / 1000).toFixed(0)} s`,
    `written to ${out}`,
    "",
  ].join("\n"),
);
