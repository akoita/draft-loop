import type { AuthorRevisionEdit, DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import {
  coveredPriorityRequirements,
  pageFitEditsToUse,
  soleProofBlockIds,
} from "./author-page-fit-proof.js";

// Fictional requirements and CV lines only.
const requirements = [
  { id: "r-kubernetes", text: "Experience operating Kubernetes clusters", priority: "critical" },
  { id: "r-python", text: "Python backend development", priority: "high" },
  { id: "r-golf", text: "Enjoys playing golf", priority: "low" },
] as const;

const texts: Record<string, string> = {
  role: "Platform engineer | Northwind | 2019 to 2024",
  old: "Operated Kubernetes clusters for the payments group, with on-call duty.",
  py1: "Built Python backend services for invoice development and delivery.",
  py2: "Led Python backend development of the reporting service.",
  golf: "Enjoys playing golf at the weekend.",
  filler: "Organised the yearly team workshop and wrote its summary.",
};

function draft(ids: readonly string[] = Object.keys(texts)): DraftArtifact {
  return {
    sections: [
      {
        id: "experience",
        kind: "experience",
        title: "Experience",
        blocks: ids.map((id) => ({
          id,
          type: id === "role" ? "paragraph" : "bullet",
          text: texts[id] ?? "",
        })),
      },
    ],
  } as unknown as DraftArtifact;
}

const deleteOf = (blockId: string): AuthorRevisionEdit =>
  ({
    op: "delete",
    blockId,
    sectionId: null,
    afterBlockId: null,
    block: null,
    findingIds: [],
  }) as unknown as AuthorRevisionEdit;

/** Applies deletes to the fictional draft. */
function apply(edits: readonly AuthorRevisionEdit[]): DraftArtifact {
  const gone = new Set(edits.map(({ blockId }) => blockId));
  return draft(Object.keys(texts).filter((id) => !gone.has(id)));
}

const lines = new Map(Object.keys(texts).map((id) => [id, id === "filler" ? 3 : 2]));
const blockCount = (artifact: DraftArtifact) => artifact.sections[0]?.blocks.length ?? 0;

function use(ids: readonly string[], fitsAt: number, applyEdits = apply) {
  return pageFitEditsToUse({
    edits: ids.map(deleteOf),
    artifact: draft(),
    requirements,
    lines,
    apply: applyEdits,
    fits: (artifact) => blockCount(artifact) <= fitsAt,
  }).map(({ blockId }) => blockId);
}

describe("soleProofBlockIds", () => {
  it("names the only block covering a priority requirement, not redundant or low-priority cover", () => {
    expect(coveredPriorityRequirements(draft(), requirements).map(({ text }) => text)).toEqual([
      "Experience operating Kubernetes clusters",
      "Python backend development",
    ]);
    expect([...soleProofBlockIds(draft(), requirements)]).toEqual(["old"]);
  });
});

describe("pageFitEditsToUse", () => {
  it("drops the delete that loses unique proof and keeps the rest", () => {
    expect(use(["old", "filler", "golf"], 4)).toEqual(["filler", "golf"]);
  });

  it("refuses a patch whose proof cannot be given back", () => {
    const stuck = (edits: readonly AuthorRevisionEdit[]) =>
      edits.some(({ blockId }) => blockId === "old") ? apply(edits) : undefined;
    expect(use(["old", "filler"], 4, stuck as typeof apply)).toEqual([]);
  });

  it("does not let two deletes remove a requirement's redundant cover together", () => {
    const used = use(["py1", "py2", "filler"], 3);
    expect(used).toContain("filler");
    expect(used.filter((id) => id === "py1" || id === "py2")).toHaveLength(1);
  });

  it("uses only as many edits as the page target needs, giving back the largest first", () => {
    expect(use(["filler", "golf", "py1"], 5)).toEqual(["py1"]);
  });

  it("keeps every safe edit when the draft is still over its pages", () => {
    expect(use(["filler", "golf"], 2)).toEqual(["filler", "golf"]);
  });

  it("gives none when the edits cannot be applied", () => {
    expect(use(["filler"], 5, (() => undefined) as unknown as typeof apply)).toEqual([]);
  });
});
