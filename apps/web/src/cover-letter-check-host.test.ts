import { describe, expect, it } from "vitest";

import { webCoverLetterCheck } from "./cover-letter-check-host.js";
import { hostOver } from "./host-test-support.js";

// An invented letter and answer.
const workspaceId = "owner";
const applicationId = "app_fixture0001";
const text = "I led a team of 40 analysts.";
const answer = {
  claims: {
    status: "checked",
    checked_sentences: 1,
    findings: [
      {
        paragraph: 0,
        sentence: text,
        about: "candidate",
        reason: "number_not_in_fact",
        numbers: ["40"],
        closest_fact: { fact_id: "f1", text: "role title: Data Analyst" },
      },
    ],
  },
  requirements: { source: "brief", total: 1, unanswered: [] },
  wording: [{ code: "word_count", match: "7" }],
  model: { provider: "anthropic", model: "claude-haiku-5-5" },
  prompt_version: "cover-letter-claims-v2",
  cost_usd: 0.002,
};
const view = {
  claims: {
    status: "checked",
    reason: null,
    checkedSentences: 1,
    findings: [
      {
        paragraph: 0,
        sentence: text,
        about: "candidate",
        reason: "number_not_in_fact",
        numbers: ["40"],
        closestFact: { factId: "f1", text: "role title: Data Analyst" },
      },
    ],
  },
  requirements: { source: "brief", total: 1, unanswered: [] },
  wording: [{ code: "word_count", paragraph: null, sentence: null, match: "7" }],
};

describe("Check my letter over HTTP", () => {
  it("sends the letter once and answers in the shared screens' shape", async () => {
    const { client, calls } = hostOver({
      "POST /v1/workspaces/{workspaceId}/applications/{applicationId}/cover-letter-check": () =>
        answer,
    });
    expect(await webCoverLetterCheck(client, workspaceId, applicationId)(text)).toEqual(view);
    expect(calls.map(({ input }) => input)).toEqual([
      { path: { workspaceId, applicationId }, body: { text } },
    ]);
  });
});
