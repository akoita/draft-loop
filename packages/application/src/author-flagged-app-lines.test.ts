import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { revisionBase } from "./author-flagged-app-lines.js";

// Fictional candidate material only.
const chunk = (id: string, sourceId: string, text: string, line: number) =>
  ({
    id,
    sourceId,
    text,
    lineStart: line,
    lineEnd: line,
    ordinal: line,
    rank: line,
  }) as unknown as ScoredEvidenceChunk;
const planned = "Planned the delivery routes for Sample Freight.";
const retrievedEvidence = [
  chunk("c1", "source-1", "Engineer at Sample Freight.", 1),
  chunk("c2", "source-1", `${planned} Built the driver rota.`, 2),
];
const evidenceManifest = [{ id: "source-1", path: "/private/cv.md", checksum: "a".repeat(64) }];

const line = (id: string, type: "paragraph" | "bullet", text: string) => ({
  id,
  type,
  text,
  claimIds: [`claim-${id}`],
});
const claim = (blockId: string, text: string, excerpt: string) => ({
  id: `claim-${blockId}`,
  text,
  sectionId: "experience",
  blockId,
  substantive: true,
  status: "unverified",
  evidence: [
    { sourcePath: "career-profile/source/source-1", locator: "version:version-1", excerpt },
  ],
});
const header = "Engineer at Sample Freight.";
const artifact = {
  id: "artifact-1",
  sections: [
    {
      id: "experience",
      kind: "experience",
      title: "Experience",
      blocks: [
        line("own", "bullet", "Wrote the handbook."),
        line("role-added-freight", "paragraph", header),
        line("selection-added-routes", "bullet", planned),
        line("selection-added-lost", "bullet", "Chaired the safety board."),
      ],
    },
  ],
  claims: [
    { ...claim("own", "Wrote the handbook.", "x"), evidence: [] },
    claim("role-added-freight", header, "Engineer at Sample Freight"),
    claim("selection-added-routes", planned, "planned the delivery  routes for Sample Freight"),
    claim("selection-added-lost", "Chaired the safety board.", "I chaired the safety board."),
  ],
} as unknown as DraftArtifact;

const base = (
  findings: Parameters<typeof revisionBase>[0]["findings"],
  extra: Partial<Parameters<typeof revisionBase>[0]> = {},
) => revisionBase({ artifact, findings, retrievedEvidence, evidenceManifest, ...extra });
const ids = (draft: DraftArtifact) =>
  draft.sections.flatMap(({ blocks }) => blocks.map(({ id }) => id));

describe("revisionBase", () => {
  it("keeps the other accomplishment of a shared line when a finding names only one (#4102)", () => {
    const rota = "Built the driver rota.";
    const shared = {
      ...artifact,
      sections: artifact.sections.map((section) => ({
        ...section,
        blocks: [
          line("own", "bullet", "Wrote the handbook."),
          {
            ...line("selection-added-routes", "bullet", `${planned} ${rota}`),
            claimIds: ["claim-selection-added-routes", "claim-selection-added-rota"],
          },
        ],
      })),
      claims: [
        ...artifact.claims.filter(({ blockId }) =>
          ["own", "selection-added-routes"].includes(blockId),
        ),
        { ...claim("selection-added-rota", rota, rota), blockId: "selection-added-routes" },
      ],
    } as unknown as DraftArtifact;
    const named = base([{ claimId: "claim-selection-added-routes", severity: "error" }], {
      artifact: shared,
    });
    expect(ids(named.artifact)).toEqual(["own", "selection-added-routes", "selection-added-rota"]);
    expect([...named.settled]).toEqual(["selection-added-routes"]);
    expect(named.artifact.claims.map(({ blockId }) => blockId)).toEqual([
      "own",
      "selection-added-routes",
      "selection-added-rota",
    ]);
    // A finding on the whole line leaves it whole.
    const whole = base([{ blockId: "selection-added-routes", severity: "error" }], {
      artifact: shared,
    });
    expect(ids(whole.artifact)).toEqual(["own", "selection-added-routes"]);
  });

  it("hands a flagged app line to the writer with its header, citing the retrieved passage", () => {
    const result = base([{ claimId: "claim-selection-added-routes", severity: "warning" }]);
    expect(ids(result.artifact)).toEqual(["own", "role-added-freight", "selection-added-routes"]);
    expect([...result.settled]).toEqual(["selection-added-routes"]);
    expect(
      result.artifact.claims.find(({ blockId }) => blockId === "selection-added-routes")?.evidence,
    ).toEqual([
      {
        sourcePath: "/private/cv.md",
        sourceChecksum: "a".repeat(64),
        locator: "line:2-2",
        excerpt: `${planned} Built the driver rota.`,
      },
    ]);
  });

  it("keeps the app's other lines out of the base, to be added again", () => {
    const result = base([{ claimId: "claim-own", severity: "error" }]);
    expect(ids(result.artifact)).toEqual(["own"]);
    expect(result.settled.size).toBe(0);
  });

  it("leaves out a line with a blocking finding that no retrieved passage states", () => {
    const result = base([{ blockId: "selection-added-lost", severity: "error" }]);
    expect(ids(result.artifact)).toEqual(["own"]);
    expect([...result.settled]).toEqual(["selection-added-lost"]);
    // A warning alone does not cost the person the line.
    expect(base([{ blockId: "selection-added-lost", severity: "warning" }]).settled.size).toBe(0);
  });

  it("hands every line it can over when the person asks for a change", () => {
    const result = base([], { directed: true });
    expect(ids(result.artifact)).toEqual(["own", "role-added-freight", "selection-added-routes"]);
  });
});
