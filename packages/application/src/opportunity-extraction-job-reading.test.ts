import { describe, expect, it } from "vitest";

import { buildOpportunityBrief } from "./opportunity-brief.js";

import {
  type OpportunityExtractionRequest,
  processOpportunityExtraction,
} from "./opportunity-extraction.js";
import { editOpportunityDraft } from "./opportunity-intake.js";

const posting = `We build payroll software for small companies.

- Design ways to evaluate AI systems.
- You have 7+ years of software engineering.`;

const request: OpportunityExtractionRequest = {
  operationId: "op-1",
  sources: [
    {
      id: "job",
      classification: "job-posting",
      status: "available",
      mediaType: "text/plain",
      checksum: "a".repeat(64),
      text: posting,
    },
  ],
};

const requirement = {
  text: "Seven years of software engineering",
  priority: "critical",
  sourceIds: ["job"],
  excerpt: null,
};

function proposal(reading: unknown) {
  return {
    schemaVersion: 1,
    role: { value: "Engineer", sourceIds: ["job"] },
    employer: null,
    location: null,
    responsibilities: [],
    requirements: [requirement],
    priorities: [],
    contradictions: [],
    jobReading: reading,
  };
}

const reading = {
  sentenceClasses: [
    { number: 1, class: "context" },
    { number: 2, class: "responsibility" },
    { number: 3, class: "must-have" },
  ],
  mission: {
    value: "Payroll for small companies",
    basis: "quoted",
    excerpt: "payroll software for small companies",
    sourceIds: ["job"],
    sentenceNumbers: [],
  },
  seniority: {
    value: "Senior",
    basis: "inferred",
    excerpt: "",
    sourceIds: ["job"],
    sentenceNumbers: [3],
  },
  scope: { value: "", basis: "none", excerpt: "", sourceIds: [], sentenceNumbers: [] },
  domain: { value: "", basis: "none", excerpt: "", sourceIds: [], sentenceNumbers: [] },
  requirementReasons: [{ requirementNumber: 1, excerpt: "You have 7+ years", sourceIds: ["job"] }],
  impliedExpectations: [{ text: "Mentors juniors", sentenceNumbers: [3, 9] }],
};

async function extract(answer: unknown) {
  let sent: OpportunityExtractionRequest | undefined;
  const result = await processOpportunityExtraction(
    {
      extract: (input) => {
        sent = input;
        return answer;
      },
    },
    request,
  );
  return { result, sent };
}

describe("job reading extraction", () => {
  it("sends the posting's sentences, numbered", async () => {
    const { sent } = await extract(proposal(null));
    expect(sent?.sentences).toEqual([
      { number: 1, sourceId: "job", text: "We build payroll software for small companies." },
      { number: 2, sourceId: "job", text: "Design ways to evaluate AI systems." },
      { number: 3, sourceId: "job", text: "You have 7+ years of software engineering." },
    ]);
  });

  it("keeps a brief without a reading when the model gives none", async () => {
    const { result } = await extract(proposal(null));
    expect(result.jobReading).toBeUndefined();
    expect(result.issues).toEqual([]);
    expect(result.requirements).toHaveLength(1);
  });

  it("maps a complete reading onto the brief's ids", async () => {
    const { result } = await extract(proposal(reading));
    const mapped = result.jobReading;
    expect(mapped?.sentences.map((sentence) => [sentence.id, sentence.class])).toEqual([
      ["reading-sentence-1", "context"],
      ["reading-sentence-2", "responsibility"],
      ["reading-sentence-3", "must-have"],
    ]);
    expect(mapped?.mission).toMatchObject({ basis: "quoted" });
    expect(mapped?.seniority).toEqual({
      basis: "inferred",
      value: "Senior",
      sentenceIds: ["reading-sentence-3"],
    });
    expect(mapped?.requirementReasons).toEqual([
      {
        requirementId: result.requirements[0]?.id,
        excerpt: "You have 7+ years",
        sourceIds: ["job"],
      },
    ]);
    expect(mapped?.impliedExpectations[0]?.sentenceIds).toEqual(["reading-sentence-3"]);
  });

  it("drops a reading that leaves a sentence unclassed, with a warning that never blocks", async () => {
    const partial = { ...reading, sentenceClasses: reading.sentenceClasses.slice(1) };
    const { result } = await extract(proposal(partial));
    expect(result.jobReading).toBeUndefined();
    expect(result.requirements).toHaveLength(1);
    expect(result.issues).toEqual([
      expect.objectContaining({
        status: "acknowledged",
        severity: "warning",
        message: "The job reading was left out: 1 of 3 posting sentences had no single class.",
      }),
    ]);
  });

  it("turns a misquoted mission into an inference, or drops the reading without one", async () => {
    const misquoted = { ...reading.mission, excerpt: "not in the posting", sentenceNumbers: [1] };
    const kept = await extract(proposal({ ...reading, mission: misquoted }));
    expect(kept.result.jobReading?.mission).toEqual({
      basis: "inferred",
      value: "Payroll for small companies",
      sentenceIds: ["reading-sentence-1"],
    });
    const dropped = await extract(
      proposal({ ...reading, mission: { ...misquoted, sentenceNumbers: [] } }),
    );
    expect(dropped.result.jobReading).toBeUndefined();
    expect(dropped.result.issues).toHaveLength(1);
  });
});

describe("job reading through an edit", () => {
  it("drops reasons for requirements the edit removed", async () => {
    const { result } = await extract(proposal(reading));
    const createdAt = "2026-12-06T10:00:00.000Z";
    const brief = buildOpportunityBrief({
      schemaVersion: 1,
      id: "brief-1",
      version: 1,
      priorVersion: null,
      status: "draft",
      createdAt,
      reviewedAt: null,
      sources: [
        {
          id: "job",
          classification: "job-posting",
          status: "available",
          provenance: { kind: "pasted-content", capturedAt: createdAt, checksum: "a".repeat(64) },
        },
      ],
      role: result.role,
      employer: null,
      responsibilities: [],
      requirements: result.requirements,
      priorities: [],
      candidateInstructions: {
        tone: null,
        applicationGoal: null,
        forbiddenLanguage: [],
        focusAreas: [],
      },
      issues: [],
      jobReading: result.jobReading,
    });
    const edited = editOpportunityDraft(
      brief,
      { requirements: [{ id: "typed", text: "Python", priority: "high", sourceIds: ["job"] }] },
      "2026-12-06T10:01:00.000Z",
    );
    expect(edited.jobReading?.requirementReasons).toEqual([]);
    expect(edited.jobReading?.sentences).toHaveLength(3);

    const kept = edited.jobReading;
    if (kept === undefined) throw new Error("expected a reading");
    const corrected = editOpportunityDraft(
      edited,
      {
        jobReading: {
          ...kept,
          sentences: kept.sentences.map((sentence, index) =>
            index === 0 ? { ...sentence, class: "not-a-requirement" } : sentence,
          ),
        },
      },
      "2026-12-06T10:02:00.000Z",
    );
    expect(corrected.version).toBe(edited.version + 1);
    expect(corrected.jobReading?.sentences[0]?.class).toBe("not-a-requirement");
    expect(corrected.requirements).toEqual(edited.requirements);
  });
});
