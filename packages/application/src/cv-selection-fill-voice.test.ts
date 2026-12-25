import { describe, expect, it } from "vitest";

import { inCvVoice } from "./cv-selection-fill-voice.js";

describe("an added line in the CV's voice", () => {
  it("replaces the candidate's third-person possessives", () => {
    expect(inCvVoice("Built the tool as his most recent project, with her team", "en")).toBe(
      "Built the tool as the most recent project, with the team",
    );
    expect(inCvVoice("His internship covered batch monitoring", "en-GB")).toBe(
      "The internship covered batch monitoring",
    );
  });

  it("leaves out a later clause that narrates the candidate (#4099)", () => {
    expect(
      inCvVoice(
        "Became the main contact of the analysts; he read the code, and they decided",
        "en",
      ),
    ).toBe("Became the main contact of the analysts");
    expect(inCvVoice("Led the audit of the ledger. She wrote the report. Cut costs.", "en")).toBe(
      "Led the audit of the ledger. Cut costs.",
    );
    for (const kept of ["He led it alone", "Led it; he agreed"]) {
      expect(inCvVoice(kept, "en")).toBe(kept);
    }
  });

  it("leaves object pronouns, other words and other languages alone", () => {
    expect(inCvVoice("Trained a colleague and handed her to the support team", "en")).toBe(
      "Trained a colleague and handed her to the support team",
    );
    expect(inCvVoice("Wrote this history of the product", "en")).toBe(
      "Wrote this history of the product",
    );
    expect(inCvVoice("A repris his manager", "fr")).toBe("A repris his manager");
  });
});
