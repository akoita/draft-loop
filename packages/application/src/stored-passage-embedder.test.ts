import type { ContextSnapshot, ScoredEvidenceChunk } from "@draft-loop/domain";
import type { TextEmbedder } from "@draft-loop/embeddings";
import {
  createMemoryPassageVectorStore,
  type PassageVectorStore,
} from "@draft-loop/storage/passage-vectors";
import { describe, expect, it } from "vitest";

import { withRequirementEvidenceMap } from "./run-requirement-evidence-map.js";
import { withStoredPassageVectors } from "./stored-passage-embedder.js";

/** Fictional passages; each text gets its own direction. */
const passages = Array.from({ length: 20 }, (_, index) => `Fictional passage ${index}.`);

function countingEmbedder(revision = "r1", failAfter = Number.POSITIVE_INFINITY) {
  const embedded: { readonly role: string; readonly texts: readonly string[] }[] = [];
  const embedder: TextEmbedder = {
    identity: {
      modelId: "fictional-embedder",
      sourceRepository: "example/fictional",
      revision,
      modelFileSha256: "a".repeat(64),
      dimensions: 2,
      pooling: "cls",
      runtime: "scripted",
    },
    embed: async (texts, role) => {
      if (embedded.length >= failAfter) throw new Error("model failed");
      embedded.push({ role, texts: [...texts] });
      return texts.map((text) => {
        const angle = (Number(/\d+/u.exec(text)?.[0] ?? 0) * Math.PI) / 40;
        return new Float32Array([Math.cos(angle), Math.sin(angle)]);
      });
    },
    dispose: async () => {},
  };
  return { embedder, embedded };
}

const over = (embedder: TextEmbedder, store: PassageVectorStore) =>
  withStoredPassageVectors(embedder, { store, workspaceId: "owner" });

describe("stored passage vectors (#4130)", () => {
  it("embeds only the passages without a vector, and answers in order", async () => {
    const store = createMemoryPassageVectorStore();
    const plain = await countingEmbedder().embedder.embed(["B 2", "A 1", "C 3", "A 1"], "document");
    const first = countingEmbedder();
    await over(first.embedder, store).embed(["A 1"], "document");
    const second = countingEmbedder();
    const vectors = await over(second.embedder, store).embed(
      ["B 2", "A 1", "C 3", "A 1"],
      "document",
    );
    expect(vectors).toEqual(plain);
    expect(second.embedded).toEqual([{ role: "document", texts: ["B 2", "C 3"] }]);
  });

  it("never stores a query, and never reads another model's vector", async () => {
    const store = createMemoryPassageVectorStore();
    const { embedder, embedded } = countingEmbedder();
    await over(embedder, store).embed(["A 1"], "query");
    await over(embedder, store).embed(["A 1"], "document");
    expect(embedded.map(({ role }) => role)).toEqual(["query", "document"]);
    const upgraded = countingEmbedder("r2");
    await over(upgraded.embedder, store).embed(["A 1"], "document");
    expect(upgraded.embedded).toHaveLength(1);
  });

  it("embeds as before when the store cannot be read or written", async () => {
    const broken: PassageVectorStore = {
      readPassageVectors: () => Promise.reject(new Error("down")),
      savePassageVectors: () => Promise.reject(new Error("down")),
    };
    const { embedder } = countingEmbedder();
    await expect(over(embedder, broken).embed(["A 1"], "document")).resolves.toHaveLength(1);
  });

  it("gives a later run the same map without reading a passage again, and keeps partial work", async () => {
    const store = createMemoryPassageVectorStore();
    const eligible = passages.map(
      (text, index) => ({ id: `chunk-${index}`, text, sourceId: "s" }) as ScoredEvidenceChunk,
    );
    const mapWith = (embedder: TextEmbedder, passageVectors: PassageVectorStore | undefined) =>
      withRequirementEvidenceMap(
        { fullSourceEvidence: async () => eligible },
        {
          requirements: [{ id: "r1", text: "Requirement 7" }],
        } as unknown as Pick<ContextSnapshot, "requirements">,
        {
          tier: "97m",
          modelRoot: "/models",
          modelService: {
            status: async () => ({ state: "ready", modelDirectory: "/models/97m" }) as never,
          },
          createEmbedder: async () => embedder,
          relevanceFloor: { maxMarginFromTop: 0.05, minimumScore: 0.5 },
          rerank: false,
          ...(passageVectors === undefined
            ? {}
            : { passageVectors: { store: passageVectors, workspaceId: "owner" } }),
        },
      ).requirementEvidenceMap();

    const without = await mapWith(countingEmbedder().embedder, undefined);
    expect(without?.mode).toBe("semantic");

    // The first run stops after two of its three batches of passages.
    const stopped = countingEmbedder("r1", 2);
    expect((await mapWith(stopped.embedder, store))?.reason).toBe("embedding-failed");
    const resumed = countingEmbedder();
    expect(await mapWith(resumed.embedder, store)).toEqual(without);
    expect(resumed.embedded.map(({ role, texts }) => [role, texts.length])).toEqual([
      ["document", 4],
      ["query", 1],
    ]);
    const later = countingEmbedder();
    expect(await mapWith(later.embedder, store)).toEqual(without);
    expect(later.embedded.map(({ role }) => role)).toEqual(["query"]);
  });
});
