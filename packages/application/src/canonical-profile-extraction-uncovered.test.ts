import type { JsonObject, ModelRequest } from "@draft-loop/providers";
import { beforeEach, describe, expect, it } from "vitest";

import type { CanonicalCandidateProfileExtractionRequest } from "./candidate-profile-extraction.js";
import {
  clearCanonicalProfileExtractionPartCache,
  executeCanonicalProfileExtractionWithFallback,
} from "./canonical-profile-extraction-fallback.js";
import { uncoveredPassages } from "./canonical-profile-extraction-uncovered.js";

// A fictional career text only.
const rules = "Each trial runs under rules fixed in an issue before the trial starts.";
const corpus = "The replay corpus holds forty invented parcels and refuses any weaker result.";
const guard = "A dry run without customer data now stops the job before anything is sent.";
const label = "Stack: Kafka, Redis.";
const text = `## Parcel sorter, a project of my own\n- ${rules} ${corpus} ${guard}\n- ${label}\n`;

type Fact = { key: string; value: string; subjectKey?: string; category?: string };
const answer = (facts: readonly Fact[], sourceId = "cv"): JsonObject => ({
  schemaVersion: 1,
  facts: facts.map(({ value, category = "achievement", ...fact }) => ({
    ...fact,
    category,
    field: "achievement",
    value,
    evidence: [{ sourceId, quote: value }],
  })),
  issues: [],
});

const controls = {
  model: {
    company: "anthropic",
    modelId: "claude-haiku-5-5",
    role: "author",
    promptTemplateVersion: "test-v1",
  } as ModelRequest<JsonObject>["model"],
  systemPrompt: "Extract facts.",
  maxOutputTokens: 8192,
  dataPolicy: {
    allowTransmission: true,
    allowedCompanies: ["anthropic"],
    sensitiveData: true,
    sensitiveDataAcknowledged: true,
  } as ModelRequest<JsonObject>["dataPolicy"],
  concurrency: 1,
  followUpUncovered: true,
};

async function extract(
  answers: readonly (JsonObject | Error)[],
  over: Partial<typeof controls> = {},
  request: Partial<CanonicalCandidateProfileExtractionRequest> = {},
  sourceText = text,
) {
  const calls: ModelRequest<JsonObject>[] = [];
  const output = await executeCanonicalProfileExtractionWithFallback(
    {
      execute: (async (call: ModelRequest<JsonObject>) => {
        const next = answers[calls.length] ?? answer([]);
        calls.push(call);
        if (next instanceof Error) throw next;
        return { output: next };
      }) as never,
    },
    {
      operationId: "op",
      sources: [
        { id: "cv", mediaType: "text/markdown", checksum: "a".repeat(64), text: sourceText },
      ],
      ...request,
    },
    { ...controls, ...over },
  );
  return { calls, facts: output.facts as readonly { key: string; value: string }[] };
}

const first = answer([{ key: "corpus", value: corpus, subjectKey: "sorter" }]);

describe("the passages that gave no fact (#4022)", () => {
  beforeEach(() => clearCanonicalProfileExtractionPartCache());

  it("finds each sentence no fact quotes, without headings or short labels", () => {
    expect(uncoveredPassages(text, [corpus])).toEqual([rules, guard]);
    expect(uncoveredPassages(text, [`${rules} ${corpus} ${guard}`])).toEqual([]);
  });

  it("counts a passage as read when its quotes hold half of it, whatever the markup", () => {
    expect(
      uncoveredPassages(`- **${guard}**`, ["A dry run without customer data now stops"]),
    ).toEqual([]);
    expect(uncoveredPassages(`- ${guard}`, ["dry run"])).toEqual([guard]);
  });

  it("asks once more for those passages alone and adds their facts", async () => {
    const { calls, facts } = await extract([
      answer([
        { key: "name", value: "Parcel sorter", subjectKey: "sorter", category: "project" },
        { key: "corpus", value: corpus, subjectKey: "sorter" },
      ]),
      answer([
        { key: "corpus", value: rules, subjectKey: "sorter" },
        { key: "again", value: corpus, subjectKey: "sorter" },
      ]),
    ]);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.input).toMatchObject({
      uncoveredPassages: [rules, guard],
      knownSubjects: [{ subjectKey: "sorter", name: "Parcel sorter" }],
    });
    expect(facts.map(({ key, value }) => [key, value])).toEqual([
      ["name", "Parcel sorter"],
      ["corpus", corpus],
      ["follow-up-1", rules],
    ]);
  });

  it("asks nothing when the first answer read the text, or when the step is off", async () => {
    const full = answer([{ key: "all", value: `${rules} ${corpus} ${guard}` }]);
    expect((await extract([full])).calls).toHaveLength(1);
    expect((await extract([first], { followUpUncovered: false })).calls).toHaveLength(1);
    // One short passage left is not worth a call.
    const most = answer([{ key: "most", value: `${rules} ${corpus}` }]);
    expect((await extract([most])).calls).toHaveLength(1);
  });

  it("keeps the first facts when the follow-up fails", async () => {
    const { calls, facts } = await extract([first, new Error("rate limited")]);
    expect(calls).toHaveLength(2);
    expect(facts.map(({ value }) => value)).toEqual([corpus]);
  });

  it("keeps only the follow-up facts that hold in the source", async () => {
    const { facts } = await extract(
      [
        first,
        answer([
          { key: "a", value: guard },
          { key: "b", value: "Invented" },
        ]),
      ],
      {},
      {
        filterGroundedProposal: (proposal) => ({
          ...proposal,
          facts: proposal.facts.filter(({ value }) => text.includes(value)),
        }),
      },
    );
    expect(facts.map(({ value }) => value)).toEqual([corpus, guard]);
  });

  it("follows up each window of a long source with that window's own passages", async () => {
    const long = Array.from(
      { length: 1_200 },
      (_, index) => `- Line ${index} moved another depot to the shared parcel sorter platform.`,
    ).join("\n");
    const { calls } = await extract([], {}, {}, long);
    const followUps = calls.filter(({ input }) => input.uncoveredPassages !== undefined);
    expect(followUps.length).toBeGreaterThan(1);
    // Only the short last window may have too little left to ask about.
    expect(calls.length - followUps.length * 2).toBeLessThanOrEqual(1);
    for (const call of followUps) {
      const [source] = call.input.sources as { text: string }[];
      for (const passage of call.input.uncoveredPassages as string[]) {
        expect(source?.text).toContain(passage);
      }
    }
  });
});
