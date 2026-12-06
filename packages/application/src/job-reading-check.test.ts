import type { JobReading } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { checkJobReading, postingSentences } from "./job-reading-check.js";

const posting = `# Senior Engineer

We build payroll software for small companies. It serves 20,000 clients.

What you'll do

- Design ways to evaluate AI systems.
- Improve the pipelines that extract knowledge.
1. You have 7+ years of software engineering.`;

const sources = [{ id: "job", text: posting, isJobPosting: true }];

function reading(overrides: Partial<JobReading> = {}): JobReading {
  return {
    sentences: [
      {
        id: "s1",
        sourceId: "job",
        text: "We build payroll software for small companies.",
        class: "context",
      },
      { id: "s2", sourceId: "job", text: "It serves 20,000 clients.", class: "context" },
      {
        id: "s3",
        sourceId: "job",
        text: "Design ways to evaluate AI systems.",
        class: "responsibility",
      },
      {
        id: "s4",
        sourceId: "job",
        text: "- Improve the pipelines that extract knowledge.",
        class: "responsibility",
      },
      {
        id: "s5",
        sourceId: "job",
        text: "You have 7+ years of software engineering.",
        class: "must-have",
      },
    ],
    mission: {
      basis: "quoted",
      value: "Payroll for small companies",
      excerpt: "payroll software for small companies",
      sourceIds: ["job"],
    },
    seniority: null,
    scope: null,
    domain: null,
    requirementReasons: [],
    impliedExpectations: [],
    ...overrides,
  };
}

describe("job reading check", () => {
  it("splits a posting into sentences and leaves headings out", () => {
    expect(postingSentences(posting)).toEqual([
      "We build payroll software for small companies.",
      "It serves 20,000 clients.",
      "Design ways to evaluate AI systems.",
      "Improve the pipelines that extract knowledge.",
      "You have 7+ years of software engineering.",
    ]);
  });

  it("passes a reading that classes every sentence from its source", () => {
    expect(checkJobReading(reading(), sources).ok).toBe(true);
  });

  it("names a posting sentence the reading leaves unclassed", () => {
    const check = checkJobReading(reading({ sentences: reading().sentences.slice(1) }), sources);
    expect(check.unclassed).toEqual(["We build payroll software for small companies."]);
    expect(check.ok).toBe(false);
  });

  it("names a sentence given two classes", () => {
    const sentences = [
      ...reading().sentences,
      { id: "s6", sourceId: "job", text: "It serves 20,000 clients.", class: "must-have" as const },
    ];
    expect(checkJobReading(reading({ sentences }), sources).classedTwice).toEqual([
      "It serves 20,000 clients.",
    ]);
  });

  it("refuses a sentence or a quote the source does not hold", () => {
    const sentences = [
      ...reading().sentences,
      { id: "s7", sourceId: "job", text: "You love Kubernetes.", class: "must-have" as const },
    ];
    const requirementReasons = [
      { requirementId: "r1", excerpt: "ten years of Rust", sourceIds: ["job"] },
    ];
    const check = checkJobReading(reading({ sentences, requirementReasons }), sources);
    expect(check.sentencesNotInSource).toEqual(["s7"]);
    expect(check.quotesNotInSource).toEqual(["requirementReasons.0"]);
  });

  it("matches across typographic quotes and spacing", () => {
    const text = "We’re hiring  an engineer who ships.";
    const sentence = {
      id: "s1",
      sourceId: "job",
      text: "We're hiring an engineer who ships.",
      class: "context" as const,
    };
    expect(
      checkJobReading(
        reading({
          sentences: [sentence],
          mission: { basis: "inferred", value: "Ship", sentenceIds: ["s1"] },
        }),
        [{ id: "job", text, isJobPosting: true }],
      ).ok,
    ).toBe(true);
  });
});
