import { describe, expect, it } from "vitest";

import { supportsProtectedValue } from "./author-grounding.js";

describe("acronyms stand as names of their own (#4167)", () => {
  it.each([
    ["CI", "Wrote social features."],
    ["AI", "Maintained the email service."],
    ["ML", "Built HTML pages."],
    ["IA", "Prepared training materials."],
    ["IT", "Built it for the finance team."],
    ["US", "They asked us to help."],
    ["RAG", "Moved files to cloud storage."],
    ["ETL", "Ran settlement reports."],
    ["CI", "Kept a continuous record of integration tests."],
  ])("refuses %s from “%s”", (value, evidence) => {
    expect(supportsProtectedValue(evidence, value)).toBe(false);
  });

  it.each([
    ["CI", "Maintained the CI/CD pipelines."],
    ["CD", "Maintained the CI/CD pipelines."],
    ["CI", "Moved builds to GitLab CI."],
    ["CI", "Introduced continuous integration."],
    ["CI", "Mise en place de l'intégration continue."],
    ["API", "Exposed APIs to partners."],
    ["API", "exposed an api"],
    ["GPT", "Compared GPT-4o with others."],
    ["SQL", "Tuned PostgreSQL."],
    ["ML", "Set up MLOps."],
    ["ML", "Trained machine learning models."],
    ["IA", "Built AI assistants."],
    ["AI", "Conception d'assistants IA."],
    ["RGPD", "Led the GDPR programme."],
    ["LLM", "Evaluated large language models."],
    ["IT", "Led the IT department."],
    ["QTS", "Holds Qualified Teacher Status."],
  ])("supports %s from “%s”", (value, evidence) => {
    expect(supportsProtectedValue(evidence, value)).toBe(true);
  });
});
