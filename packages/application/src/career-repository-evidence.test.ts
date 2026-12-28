import { describe, expect, it } from "vitest";
import { careerRepositoryEvidence } from "./career-repository-evidence.js";

const source = (id: string, mediaType: string) => ({
  source: { id },
  latestVersion: { mediaType, sizeBytes: 10, createdAt: `2026-01-0${id}` },
});

describe("the evidence a repository search reads (#4200)", () => {
  it("reads the newest profile's facts and quotes and the text sources", async () => {
    const profile = (version: number, value: string) => ({
      profile: {
        id: "p",
        version,
        facts: [
          { category: "contact", field: "github", value, provenance: [{ quote: "quoted" }] },
          { category: "project", field: "name", value: "Tidemark", provenance: [{}] },
        ],
      },
    });
    const read: string[] = [];
    const found = await careerRepositoryEvidence(
      {
        service: {
          readWorkspace: async () => ({
            candidateKnowledgeSelection: [{ storeId: "s", knowledgeBaseId: "b" }],
          }),
          listCanonicalCandidateProfileVersions: async () => [
            profile(2, "github.com/new"),
            profile(1, "github.com/old"),
          ],
        } as never,
        intake: {
          listSources: async () => [
            source("1", "text/markdown"),
            source("2", "application/pdf"),
            source("3", "text/plain"),
          ],
          readSourceFile: async (_base: string, id: string) => {
            read.push(id);
            if (id === "3") throw new Error("missing");
            return { bytes: new TextEncoder().encode("my notes") };
          },
        } as never,
      },
      "/workspace",
    );
    expect(found).toMatchObject({
      contacts: ["github.com/new"],
      texts: ["quoted", "Tidemark", "my notes"],
    });
    expect([...(found.facts?.values() ?? [])]).toEqual([{ text: "Tidemark", field: "name" }]);
    expect(read).toEqual(["3", "1"]);
  });
});
