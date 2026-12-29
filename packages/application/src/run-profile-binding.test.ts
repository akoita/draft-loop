import type { ContextSnapshot } from "@draft-loop/domain";
import { describe, expect, it } from "vitest";

import {
  factsOfRunSources,
  profileFitsSelection,
  profileIsBehindRun,
} from "./run-profile-binding.js";

type Selection = NonNullable<ContextSnapshot["candidateKnowledgeSelection"]>;

/** Knowledge bases of one store, each with its files as `source@version`. */
const selection = (bases: Record<string, readonly string[]>) =>
  ({
    schemaVersion: 1,
    capturedAt: "2026-01-01T00:00:00.000Z",
    entries: Object.entries(bases).map(([knowledgeBaseId, files]) => ({
      storeId: "store",
      knowledgeBaseId,
      sources: files.map((file) => {
        const [sourceId, versionId] = file.split("@");
        return { sourceId, versionId };
      }),
    })),
  }) as unknown as Selection;

const fact = (id: string, sourceId: string, versionId: string) => ({
  id,
  provenance: [{ storeId: "store", knowledgeBaseId: "career", sourceId, versionId }] as never,
});

describe("the profile a run may use", () => {
  const read = selection({ career: ["cv@1", "notes@1"] });

  it("fits while its knowledge bases are selected, whatever happened to their files", () => {
    const changed = selection({ career: ["cv@2", "talk@1"], extra: ["x@1"] });
    expect(profileFitsSelection(read, changed)).toBe(true);
    expect(profileIsBehindRun(read, changed)).toBe(true);
    expect(profileIsBehindRun(read, read)).toBe(false);
    expect(profileFitsSelection(read, selection({ extra: ["x@1"] }))).toBe(false);
    expect(profileFitsSelection(undefined, read)).toBe(false);
  });

  it("states only facts read from a file version the run has", () => {
    const facts = [
      fact("kept", "notes", "1"),
      fact("replaced", "cv", "1"),
      fact("gone", "old", "1"),
    ];
    const run = selection({ career: ["cv@2", "notes@1"] });
    expect(factsOfRunSources(facts, run).map(({ id }) => id)).toEqual(["kept"]);
    expect(factsOfRunSources(facts, undefined)).toHaveLength(3);
  });
});
