import type { ContextSnapshot } from "@draft-loop/domain";
import type { JsonObject } from "@draft-loop/providers";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import {
  critiqueOutputSchemaWithCoverageJudgements,
  parseCritique,
  withResolvableFindingTargets,
} from "./critic-critique-contract.js";

const findingItems = (schema: JsonObject) =>
  ((schema.properties as JsonObject).findings as JsonObject).items as JsonObject;

const finding = (fields: Record<string, string>) => ({
  id: "f1",
  code: "unsupported-claim",
  category: "evidence",
  severity: "error",
  message: "Claim claim-1 lacks support.",
  ...fields,
});

const artifact = {
  claims: [{ id: "claim-1" }],
  sections: [{ id: "experience", blocks: [] }],
} as unknown as DraftArtifact;
const context = { requirements: [{ id: "req-1" }] } as unknown as ContextSnapshot;

describe("critic finding targets (#2232)", () => {
  it("declares the targets as required strings in the schema", () => {
    const targeted = findingItems(critiqueOutputSchemaWithCoverageJudgements);
    expect(targeted.required).toEqual([
      "id",
      "code",
      "category",
      "severity",
      "message",
      "claimId",
      "sectionId",
      "requirementId",
    ]);
    expect(targeted.additionalProperties).toBe(false);
  });

  it("reads an empty target as none", () => {
    const parsed = parseCritique({
      findings: [finding({ claimId: " claim-1 ", sectionId: "", requirementId: "" })],
    });
    expect(parsed.findings[0]).toMatchObject({ claimId: "claim-1" });
    expect(parsed.findings[0]).not.toHaveProperty("sectionId");
    expect(parsed.findings[0]).not.toHaveProperty("requirementId");
  });

  it("drops a target the artifact or the job does not have", () => {
    const parsed = parseCritique({
      findings: [
        finding({ claimId: "claim-1", sectionId: "experience", requirementId: "req-1" }),
        finding({ claimId: "claim-404", sectionId: "missing", requirementId: "req-404" }),
      ],
    });
    const resolved = withResolvableFindingTargets(parsed, artifact, context);
    expect(resolved.findings[0]).toMatchObject({
      claimId: "claim-1",
      sectionId: "experience",
      requirementId: "req-1",
    });
    expect(resolved.findings[1]).not.toHaveProperty("claimId");
    expect(resolved.findings[1]).not.toHaveProperty("sectionId");
    expect(resolved.findings[1]).not.toHaveProperty("requirementId");
    expect(resolved.findings[1]?.message).toBe("Claim claim-1 lacks support.");
  });
});
