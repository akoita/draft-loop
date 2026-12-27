import { describe, expect, it } from "vitest";

import { renderApplicationMaterialDocument } from "./application-material-document.js";

const letter = {
  id: "amd_letterfixture01",
  kind: "cover-letter" as const,
  title: "Data Analyst at Example Co",
  language: "en",
  createdAt: "2026-11-08T03:00:00.000Z",
  items: [
    { question: "", text: "As a data analyst I cut report time by 40% for the finance team." },
    { question: "", text: "I would like to bring the same care to your reporting." },
  ],
};

describe("application material document", () => {
  it("refuses an unknown template", () => {
    expect(() => renderApplicationMaterialDocument(letter, "pdf", { templateId: "neon" })).toThrow(
      RangeError,
    );
  });
});
