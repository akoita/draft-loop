import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { revisionBase } from "./author-flagged-app-lines.js";
import { roleHeaderFindings, settleLostRoleHeaders } from "./author-lost-role-headers.js";
import { buildGroundedAuthorArtifact } from "./author-output.js";
import { buildRoleFrame, type RoleFrame } from "./role-frame.js";

// Fictional jobs and evidence only.
const chunk = (id: string, text: string, rank: number): ScoredEvidenceChunk => ({
  id,
  workspaceId: "workspace-1",
  sourceId: "source-1",
  ordinal: rank,
  lineStart: rank + 1,
  lineEnd: rank + 1,
  checksum: "a".repeat(64),
  text,
  rank,
});
const ledgerWork = "Designed the settlement ledger.";
const freightWork = "Planned the delivery routes.";
const freightMore = "Wrote the depot reports.";
const passages = [
  chunk("ledger", "Staff Engineer, Example Ledger, 2022 to present", 0),
  chunk("ledger-work", ledgerWork, 1),
  chunk("freight-work", `${freightWork} ${freightMore}`, 2),
];
const freightPassage = chunk("freight", "Engineer, Sample Freight, 2018 to 2022", 3);

const provenance = [
  { sourceId: "source-1", versionId: "version-1", kind: "candidate-provided", quote: "A quote." },
];
const role = (subjectId: string, title: string, employer: string, dates: string) =>
  Object.entries({ role: title, employer, date: dates }).map(([category, value]) => ({
    id: `${subjectId}-${category}`,
    category,
    subjectId,
    value,
    provenance,
  }));
const frame = buildRoleFrame([
  ...role("ledger", "Staff Engineer", "Example Ledger", "2022 to present"),
  ...role("freight", "Engineer", "Sample Freight", "2018 to 2022"),
] as never);

const line = (type: "paragraph" | "bullet", text: string, cite: string) => ({
  type,
  text,
  claims: [{ text, substantive: true, evidenceChunkIds: [cite] }],
});
const evidenceManifest = [{ id: "source-1", path: "career.md", checksum: "b".repeat(64) }] as const;
/** Two jobs; the header of the second states dates no passage holds. */
const build = (
  retrievedEvidence: readonly ScoredEvidenceChunk[],
  roles?: RoleFrame["roles"],
  header = "Engineer, Sample Freight | 2017 to 2023",
) =>
  buildGroundedAuthorArtifact({
    executionId: "run-1:author:1",
    context: { language: "en", evidenceManifest },
    retrievedEvidence,
    roles,
    proposal: {
      sections: [
        {
          title: "Experience",
          kind: "experience",
          blocks: [
            line("paragraph", "Staff Engineer, Example Ledger | 2022 to present", "ledger"),
            line("bullet", ledgerWork, "ledger-work"),
            line("paragraph", header, "freight-work"),
            line("bullet", freightWork, "freight-work"),
            line("bullet", freightMore, "freight-work"),
          ],
        },
      ],
    },
  });
const texts = (artifact: DraftArtifact) =>
  artifact.sections.flatMap(({ blocks }) => blocks.map(({ text }) => text));
const ledgerLines = ["Staff Engineer, Example Ledger | 2022 to present", ledgerWork];
const freightLine = "Engineer, Sample Freight | 2018 to 2022";

describe("a job header that fails grounding (#4083)", () => {
  it("is written from the profile when a retrieved passage supports it", () => {
    const built = build([...passages, freightPassage], frame.roles);
    expect(texts(built.artifact)).toEqual([...ledgerLines, freightLine, freightWork, freightMore]);
    expect(built).toMatchObject({ replacedHeaders: 1, removedBlocks: 0, lostHeaders: [] });
    // It is an ordinary line of the draft, so the next revision can keep it.
    expect(built.artifact.sections[0]?.blocks[2]?.id).toMatch(/^block-/u);
  });

  it("is placed with the profile's own sources when no passage supports it", () => {
    const built = build(passages, frame.roles);
    expect(built.lostHeaders).toHaveLength(1);
    const { artifact, replaced, leftOut } = settleLostRoleHeaders(
      built.artifact,
      built.lostHeaders,
      frame,
    );
    expect({ replaced, leftOut }).toEqual({ replaced: 1, leftOut: 0 });
    expect(texts(artifact)).toEqual([...ledgerLines, freightLine, freightWork, freightMore]);
    expect(artifact.claims.some(({ blockId }) => blockId === "role-added-freight")).toBe(true);
    // The revision's base keeps it over the writer's lines.
    const base = revisionBase({
      artifact,
      findings: [],
      retrievedEvidence: passages,
      evidenceManifest,
    });
    expect(texts(base.artifact)).toEqual(texts(artifact));
  });

  it("takes its lines out when nothing says which job they belong to", () => {
    for (const [roles, header] of [
      [undefined, undefined],
      [frame, "Engineer, Unknown Works | 2017 to 2023"],
    ] as const) {
      const built = build(passages, roles?.roles, header);
      const settled = settleLostRoleHeaders(built.artifact, built.lostHeaders, roles);
      expect(texts(settled.artifact)).toEqual(ledgerLines);
      expect(settled.leftOut).toBe(2);
      expect(settled.artifact.claims).toHaveLength(2);
    }
  });

  it("reports both outcomes, and only the lines left out block", () => {
    expect(roleHeaderFindings(0, 0)).toEqual([]);
    expect(roleHeaderFindings(2, 1).map(({ severity }) => severity)).toEqual(["warning", "error"]);
  });
});
