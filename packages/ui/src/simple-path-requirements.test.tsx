import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { OpportunityLatestBrief, OpportunityRecordResult } from "./bridge.js";
import { JobRequirementsExtraction } from "./job-requirements-extraction.js";
import { acceptBriefForPerson, briefReadyToAccept } from "./simple-path-requirements.js";

const latest: OpportunityLatestBrief = {
  workspaceId: "workspace-1",
  briefId: "brief-1",
  version: 2,
  status: "draft",
  requirementCount: 5,
  criticalCount: 2,
};

function record(overrides: Partial<OpportunityRecordResult> = {}): OpportunityRecordResult {
  return {
    workspaceId: "workspace-1",
    briefId: "brief-1",
    version: 2,
    priorVersion: 1,
    status: "draft",
    createdAt: "2026-12-07T10:00:00.000Z",
    reviewedAt: null,
    checksum: "d".repeat(64),
    sources: [],
    role: { value: "Platform engineer", sourceIds: [] },
    employer: { value: "Acme", sourceIds: [] },
    responsibilities: [],
    requirements: [],
    priorities: [],
    candidateInstructions: {
      tone: null,
      applicationGoal: null,
      forbiddenLanguage: [],
      focusAreas: [],
    },
    issues: [],
    ...overrides,
  };
}

describe("accepting the requirements on the simple path", () => {
  it("accepts only a finished draft that holds requirements", () => {
    expect(briefReadyToAccept(latest)).toBe(true);
    expect(briefReadyToAccept({ ...latest, status: "reviewed" })).toBe(false);
    expect(briefReadyToAccept({ ...latest, requirementCount: 0 })).toBe(false);
    expect(briefReadyToAccept({ ...latest, extraction: "pending" })).toBe(false);
    expect(briefReadyToAccept({ ...latest, extraction: "failed" })).toBe(false);
    expect(briefReadyToAccept(null)).toBe(false);
  });

  it("marks the draft reviewed at the version it read", async () => {
    const reviewOpportunity = vi.fn(async () => record({ status: "reviewed" }));
    const accepted = await acceptBriefForPerson(
      { getOpportunity: async () => record(), reviewOpportunity },
      latest,
    );
    expect(accepted).toBe(true);
    expect(reviewOpportunity).toHaveBeenCalledWith("brief-1", 2);
  });

  it("leaves a draft with an open problem for the person", async () => {
    const reviewOpportunity = vi.fn(async () => record({ status: "reviewed" }));
    const accepted = await acceptBriefForPerson(
      {
        getOpportunity: async () =>
          record({
            issues: [
              {
                id: "issue-1",
                code: "partial-fetch",
                status: "open",
                severity: "error",
                message: "Only part of the page was read.",
                sourceIds: [],
              },
            ],
          }),
        reviewOpportunity,
      },
      latest,
    );
    expect(accepted).toBe(false);
    expect(reviewOpportunity).not.toHaveBeenCalled();
  });

  it("leaves the draft as it was when the review is refused", async () => {
    const accepted = await acceptBriefForPerson(
      {
        getOpportunity: async () => record(),
        reviewOpportunity: async () => {
          throw new Error("conflict");
        },
      },
      latest,
    );
    expect(accepted).toBe(false);
  });
});

describe("reading the job ad on the simple path", () => {
  const binding = {
    workspaceId: "workspace-1",
    createOpportunity: async () => record(),
    writingModel: { company: "anthropic", model: "claude-haiku-5-5" },
    disabled: false,
  };

  it("starts reading at once, with no consent step", () => {
    const html = renderToStaticMarkup(<JobRequirementsExtraction binding={binding} automatic />);
    expect(html).toContain("Extracting requirements…");
    expect(html).not.toContain("Send the job description to the writing model?");
  });

  it("waits for the person otherwise", () => {
    const html = renderToStaticMarkup(<JobRequirementsExtraction binding={binding} />);
    expect(html).toContain(">Extract requirements<");
  });
});
