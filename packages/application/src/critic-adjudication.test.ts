import { createHash } from "node:crypto";

import { maximumCoverageJudgementRationaleCharacters } from "@draft-loop/validation";
import { describe, expect, it } from "vitest";

import { promptTemplateVersion } from "./author-adjudication.js";
import {
  coverageJudgementInstructionsVersion,
  criticSystemPrompt,
  withCoverageJudgementInstructions,
} from "./critic-adjudication.js";

describe("critic prompt text", () => {
  // A run's record names the prompt by its version. When this digest changes, the text changed: give
  // `promptTemplateVersion` a new version in the same change, then update the digest.
  it("is the text its version names", () => {
    expect(promptTemplateVersion("critic")).toBe("cli-critic-v13");
    expect(createHash("sha256").update(criticSystemPrompt).digest("hex")).toBe(
      "2f04967abfba063a9ef2f849747b398b068e26913b68247580f44973518ec937",
    );
  });

  it("leaves what the draft leaves out to its own call", () => {
    expect(criticSystemPrompt).not.toContain("omission");
  });

  it("asks for each finding's target in its own fields", () => {
    expect(criticSystemPrompt).toContain("claimId is the id of the artifact claim it concerns");
    expect(criticSystemPrompt).toContain("leave a field as an empty string when it does not apply");
  });
});

describe("coverage judgement instructions", () => {
  it("appends the fixed block after the prompt without changing it", () => {
    const base = criticSystemPrompt;
    const prompt = withCoverageJudgementInstructions(base);

    expect(coverageJudgementInstructionsVersion).toBe("coverage-judgement-v3");
    expect(prompt.startsWith(`${base}\n\nCoverage judgement (coverage-judgement-v3):`)).toBe(true);
    // Demonstrated behaviour counts; shared words alone still do not (#1970).
    expect(prompt).toContain("describes concrete work that demonstrates it");
    expect(prompt).toContain("merely share words or a topic");
    expect(prompt).toContain("coverageJudgementRequests");
    expect(prompt).toContain("the whole draft artifact in the input");
    expect(prompt).toContain("candidate blocks are only hints and may be empty");
    expect(prompt).toContain("Return `satisfied` when some artifact block states the requirement");
    expect(prompt).toContain("from anywhere in the artifact");
    expect(prompt).not.toContain("Cite only candidate block ids");
    expect(prompt).toContain(
      `${maximumCoverageJudgementRationaleCharacters} characters or fewer, with no reasoning transcript`,
    );
    expect(prompt).toContain("These verdicts are separate from findings.");
  });
});
