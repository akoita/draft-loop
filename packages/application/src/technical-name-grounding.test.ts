import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type { AuthorArtifactProposal } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { groundAuthorProposal } from "./author-grounded-filter.js";
import { supportsProtectedValue } from "./author-grounding.js";
import { supportsTechnicalNameForm } from "./technical-name-grounding.js";

describe("technical names in another number or word order (#4166)", () => {
  it.each([
    ["API REST", "Exposed REST APIs to partners."],
    ["APIs REST", "Exposed a REST API to partners."],
    ["WebSockets", "Streamed updates over a WebSocket."],
    ["WebSocket", "Streamed updates over WebSockets."],
    ["LLMs", "Reviewed every LLM call."],
    ["Serveur MCP", "Published an MCP server."],
    ["Outils MCP", "Published twelve MCP tools."],
    ["Pipelines CI", "Maintained the CI/CD pipelines."],
  ])("supports %s from “%s”", (value, evidence) => {
    expect(supportsProtectedValue(evidence, value)).toBe(true);
  });

  it.each([
    ["words of two sentences", "API REST", "Built a REST client. APIs came later."],
    ["words apart in a sentence", "API REST", "REST clients call the public API."],
    ["a missing word", "API GraphQL", "Exposed REST APIs."],
    ["another technology", "WebSockets", "Streamed updates over WebRTC."],
    ["one word used twice", "API API", "Exposed one REST API."],
  ])("refuses %s", (_, value, evidence) => {
    expect(supportsProtectedValue(evidence, value)).toBe(false);
  });

  it("leaves names without a technical word to the stricter rules", () => {
    expect(supportsTechnicalNameForm("Worked at North Bank.", "Bank North")).toBe(false);
    expect(supportsTechnicalNameForm("Worked with Martin Roger.", "Roger Martins")).toBe(false);
  });

  it("keeps an accepted French correction that names the interface", () => {
    const chunk: ScoredEvidenceChunk = {
      id: "work",
      workspaceId: "workspace-1",
      sourceId: "source-1",
      ordinal: 0,
      lineStart: 1,
      lineEnd: 1,
      checksum: "a".repeat(64),
      text: "Built Python services for asynchronous job processing, with REST APIs and near real-time WebSocket updates.",
      rank: 0,
    };
    const claims = [
      "Conçu des services Python de traitement asynchrone",
      "API REST",
      "mises à jour par WebSockets en quasi temps réel",
    ];
    const text = `${claims.join(", ")}.`;
    const proposal = {
      sections: [
        {
          title: "Expérience",
          kind: "experience",
          blocks: [
            {
              type: "bullet",
              text,
              claims: claims.map((claim) => ({
                text: claim,
                substantive: true,
                evidenceChunkIds: ["work"],
              })),
            },
          ],
        },
      ],
    } as AuthorArtifactProposal;

    const result = groundAuthorProposal(proposal, [chunk]);

    expect("failed" in result ? result.reason : result.proposal.sections[0]?.blocks[0]?.text).toBe(
      text,
    );
  });
});
