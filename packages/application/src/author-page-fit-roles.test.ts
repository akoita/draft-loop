import type { ScoredEvidenceChunk } from "@draft-loop/domain";
import {
  getRenderingTemplate,
  type LengthPageTarget,
  profileFromTemplate,
} from "@draft-loop/rendering";
import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { buildAuthorArtifact } from "./author-output.js";
import { authorPageFit, usablePageFitEdits } from "./author-page-fit.js";
import { roleBlocksToSpare, roleEntries, soleRoleBlockIds } from "./author-page-fit-roles.js";
import { defaultExportTemplateId } from "./export-document.js";

const manifest = [{ id: "source", path: "/private/resume.md", checksum: "a".repeat(64) }];
const pageTarget: LengthPageTarget | undefined = undefined;
const profile = profileFromTemplate(getRenderingTemplate(defaultExportTemplateId(pageTarget)));

const roles = [
  { header: "Platform engineer | Northwind | 2019 to 2024", bullets: 3, lines: 0 },
  { header: "Software engineer | Fabrikam | 2015 to 2019", bullets: 1, lines: 0 },
  { header: "Developer | Contoso | 2012 to 2015", bullets: 0, lines: 1 },
];

function bulletText(role: number, index: number): string {
  return `Delivered capability ${role}.${index} for the payments group, covering design, rollout, monitoring and the handover to the operations team that ran it.`;
}

/** A CV of three roles: three bullets, one bullet, and one plain line with no bullet. */
function draft(): DraftArtifact {
  const texts = roles.flatMap(({ header, bullets, lines }, role) => [
    { type: "paragraph" as const, text: header },
    ...Array.from({ length: bullets }, (_, index) => ({
      type: "bullet" as const,
      text: bulletText(role, index),
    })),
    ...Array.from({ length: lines }, (_, index) => ({
      type: "paragraph" as const,
      text: `Maintained the billing services of line ${index} and their nightly batch jobs for the whole period.`,
    })),
  ]);
  const evidence: ScoredEvidenceChunk[] = texts.map(({ text }, line) => ({
    id: `chunk-${line}`,
    workspaceId: "workspace",
    sourceId: "source",
    ordinal: line,
    lineStart: line,
    lineEnd: line,
    checksum: "b".repeat(64),
    text,
    rank: line,
  }));
  return buildAuthorArtifact({
    proposal: {
      sections: [
        {
          title: "Experience",
          kind: "experience",
          blocks: texts.map(({ type, text }, line) => ({
            type,
            text,
            claims: [{ text, substantive: true, evidenceChunkIds: [`chunk-${line}`] }],
          })),
        },
      ],
    },
    executionId: "execution-current",
    context: { language: "en", evidenceManifest: manifest },
    retrievedEvidence: evidence,
    createdAt: "2026-10-01T00:00:00.000Z",
  });
}

function blocksOf(artifact: DraftArtifact) {
  return artifact.sections.flatMap(({ blocks }) => blocks);
}

const noEdit = { blockId: null, sectionId: null, afterBlockId: null, block: null, findingIds: [] };

describe("roleEntries", () => {
  it("groups the blocks under each role header line", () => {
    const artifact = draft();
    const blocks = blocksOf(artifact);
    expect(blocks).toHaveLength(8);
    const entries = roleEntries(artifact, profile);
    expect(entries.map((entry) => entry.blocks.map(({ id }) => id))).toEqual([
      [blocks[1]?.id, blocks[2]?.id, blocks[3]?.id],
      [blocks[5]?.id],
      [blocks[7]?.id],
    ]);
    expect(entries.map((entry) => entry.blocks.map(({ bullet }) => bullet))).toEqual([
      [true, true, true],
      [true],
      [false],
    ]);
  });
});

describe("soleRoleBlockIds", () => {
  it("names a role's only bullet, and its only line when it has no bullet", () => {
    const artifact = draft();
    const blocks = blocksOf(artifact);
    expect([...soleRoleBlockIds(roleEntries(artifact, profile))]).toEqual([
      blocks[5]?.id,
      blocks[7]?.id,
    ]);
  });
});

describe("roleBlocksToSpare", () => {
  it("spares the first bullet of a role whose bullets a patch all deletes", () => {
    const artifact = draft();
    const blocks = blocksOf(artifact);
    const entries = roleEntries(artifact, profile);
    const all = new Set([blocks[1]?.id, blocks[2]?.id, blocks[3]?.id] as string[]);
    expect([...roleBlocksToSpare(entries, all)]).toEqual([blocks[1]?.id]);
    const some = new Set([blocks[1]?.id, blocks[3]?.id] as string[]);
    expect([...roleBlocksToSpare(entries, some)]).toEqual([]);
  });
});

describe("a shortening request and a role's last line", () => {
  it("tells the request that a role's only bullet or only line stays", () => {
    const artifact = draft();
    const pageFit = authorPageFit(artifact, artifact, pageTarget);
    expect(pageFit.blocks.map(({ keep }) => keep)).toEqual([
      true,
      false,
      false,
      false,
      true,
      true,
      true,
      true,
    ]);
  });

  it("drops the delete that would leave a role's header line alone", () => {
    const artifact = draft();
    const blocks = blocksOf(artifact);
    const pageFit = authorPageFit(artifact, artifact, pageTarget);
    const output = {
      edits: [1, 2, 3, 5, 7].map((index) => ({
        ...noEdit,
        op: "delete",
        blockId: blocks[index]?.id,
      })),
    };
    const edits = usablePageFitEdits(output, artifact, pageFit, roleEntries(artifact, profile));
    expect(edits.map(({ blockId }) => blockId)).toEqual([blocks[2]?.id, blocks[3]?.id]);
  });
});
