import { describe, expect, it } from "vitest";

import { type JobReading, opportunityBriefSchema } from "./index.js";

const createdAt = "2026-12-06T10:00:00.000Z";

function brief() {
  return {
    schemaVersion: 1,
    id: "brief-1",
    version: 1,
    priorVersion: null,
    status: "draft",
    createdAt,
    reviewedAt: null,
    sources: [
      {
        id: "job-source",
        classification: "job-posting",
        status: "available",
        provenance: { kind: "pasted-content", capturedAt: createdAt, checksum: "a".repeat(64) },
      },
    ],
    role: { value: "Senior Engineer", sourceIds: ["job-source"] },
    employer: null,
    responsibilities: [],
    requirements: [
      {
        id: "requirement-1",
        text: "Seven years of software engineering",
        priority: "critical",
        sourceIds: ["job-source"],
      },
    ],
    priorities: [],
    candidateInstructions: {
      tone: null,
      applicationGoal: null,
      forbiddenLanguage: [],
      focusAreas: [],
    },
    issues: [],
  };
}

const reading: JobReading = {
  sentences: [
    { id: "s1", sourceId: "job-source", text: "We run payroll for SMBs.", class: "context" },
    {
      id: "s2",
      sourceId: "job-source",
      text: "You have 7+ years of software engineering.",
      class: "must-have",
    },
  ],
  mission: {
    basis: "quoted",
    value: "Make payroll simple",
    excerpt: "We run payroll for SMBs.",
    sourceIds: ["job-source"],
  },
  seniority: { basis: "inferred", value: "Senior individual contributor", sentenceIds: ["s2"] },
  scope: null,
  domain: null,
  requirementReasons: [
    { requirementId: "requirement-1", excerpt: "You have 7+ years", sourceIds: ["job-source"] },
  ],
  impliedExpectations: [{ id: "i1", text: "Mentors others", sentenceIds: ["s2"] }],
};

const parse = (jobReading: unknown) => opportunityBriefSchema.safeParse({ ...brief(), jobReading });

describe("job reading", () => {
  it("keeps a brief without a reading valid", () => {
    expect(opportunityBriefSchema.safeParse(brief()).success).toBe(true);
  });

  it("accepts a reading whose references resolve", () => {
    expect(parse(reading).success).toBe(true);
  });

  it("refuses a sentence id given twice", () => {
    const sentences = [reading.sentences[0], { ...reading.sentences[1], id: "s1" }];
    expect(parse({ ...reading, sentences }).success).toBe(false);
  });

  it("refuses a sentence from a source the brief does not hold", () => {
    const sentences = [{ ...reading.sentences[0], sourceId: "elsewhere" }, reading.sentences[1]];
    expect(parse({ ...reading, sentences }).success).toBe(false);
  });

  it("refuses a quoted aspect without its quote", () => {
    const { excerpt: _excerpt, ...mission } = reading.mission as { excerpt: string };
    expect(parse({ ...reading, mission }).success).toBe(false);
  });

  it("refuses an inference that cites no sentence of the reading", () => {
    const seniority = { basis: "inferred", value: "Senior", sentenceIds: ["s9"] };
    expect(parse({ ...reading, seniority }).success).toBe(false);
  });

  it("refuses a reason for a requirement the brief does not list", () => {
    const requirementReasons = [{ ...reading.requirementReasons[0], requirementId: "nope" }];
    expect(parse({ ...reading, requirementReasons }).success).toBe(false);
  });

  it("refuses two reasons for one requirement", () => {
    const requirementReasons = [reading.requirementReasons[0], reading.requirementReasons[0]];
    expect(parse({ ...reading, requirementReasons }).success).toBe(false);
  });
});
