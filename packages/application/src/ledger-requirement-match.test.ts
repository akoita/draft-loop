import type { CrossEncoder, EmbeddingModelIdentity, TextEmbedder } from "@draft-loop/embeddings";
import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { describe, expect, it } from "vitest";

import {
  ledgerEntryText,
  ledgerEntryUsableOnCv,
  matchRequirementsToLedger,
} from "./ledger-requirement-match.js";

// Fictional accomplishments only.
const inferred = <Value extends string>(value: Value) => ({
  basis: "inferred" as const,
  value,
  readsFrom: { entryIds: [] as string[], factIds: ["f"] },
});

function entry(
  id: string,
  action: string,
  review?: AccomplishmentLedgerEntry["review"],
): AccomplishmentLedgerEntry {
  return {
    id,
    subjectId: "s1",
    roleFactIds: ["f"],
    action: inferred(action),
    part: inferred("led" as const),
    scale: null,
    outcome: id === "lead" ? inferred("Shipped on time") : null,
    consequence: null,
    skills: [],
    strength: "activity-only",
    ...(review === undefined ? {} : { review }),
  };
}

const at = "2026-12-06T10:00:00.000Z";
const entries = [
  entry("lead", "Led five engineers through a platform rewrite"),
  entry("kube", "Ran Kubernetes clusters for a payments platform"),
  entry("wrong", "Led a cloud migration", { wrong: true, reviewedAt: at }),
  entry("interview", "Managed a vendor dispute", {
    wrong: false,
    usage: "interview-only",
    reviewedAt: at,
  }),
];

const requirements = [
  { id: "r-lead", text: "Engineering leadership" },
  { id: "r-kube", text: "Kubernetes operations" },
];

const identity: EmbeddingModelIdentity = {
  modelId: "fake-model",
  sourceRepository: "example/fake",
  revision: "rev-1",
  modelFileSha256: "a".repeat(64),
  dimensions: 2,
  pooling: "cls",
  runtime: "fake-runtime",
};

const vectorOf = (text: string) =>
  /lead|Led five/iu.test(text) ? [1, 0] : /kube/iu.test(text) ? [0, 1] : [0.5, 0.5];

const embedder: TextEmbedder = {
  identity,
  embed: async (texts: readonly string[]) =>
    texts.map((text: string) => Float32Array.from(vectorOf(text))),
} as unknown as TextEmbedder;

describe("matching requirements to the ledger", () => {
  it("leaves out entries the candidate set aside and finds each requirement's entries", async () => {
    const match = await matchRequirementsToLedger({
      requirements,
      ledger: { entries },
      embedder,
      floor: { maxMarginFromTop: 0.1, minimumScore: 0.8 },
    });

    expect(match.usableEntryIds).toEqual(["lead", "kube"]);
    expect(match.map.mode).toBe("semantic");
    const first = (id: string) =>
      match.map.entries.find((item) => item.requirementId === id)?.candidates[0]?.chunkId;
    expect(first("r-lead")).toBe("lead");
    expect(first("r-kube")).toBe("kube");
  });

  it("reads one entry per accomplishment when the ledger repeats it (#4026)", async () => {
    const fuller = entry(
      "fuller",
      "Ran Kubernetes clusters for a payments platform across 3 regions",
    );
    const { usableEntryIds } = await matchRequirementsToLedger({
      requirements,
      ledger: { entries: [...entries, fuller] },
      embedder,
    });
    expect(usableEntryIds).toEqual(["lead", "fuller"]);
  });

  it("falls back to keywords without a model and lets the cross-encoder reorder", async () => {
    const encoder: CrossEncoder = {
      identity: { ...identity, modelId: "fake-reranker" },
      score: async (_query: string, texts: readonly string[]) =>
        texts.map((text) => (/payments/u.test(text) ? 2 : 1)),
    } as unknown as CrossEncoder;
    const match = await matchRequirementsToLedger({
      requirements: [{ id: "r-platform", text: "platform engineering" }],
      ledger: { entries },
      encoder,
    });
    expect(match.map.mode).toBe("keyword");
    expect(match.map.rerank?.status).toBe("reranked");
    expect(match.map.entries[0]?.candidates.map(({ chunkId }) => chunkId)).toEqual([
      "kube",
      "lead",
    ]);
  });

  it("reads an entry's text from its fields and keeps interview-only off the CV", () => {
    expect(ledgerEntryText(entries[0] as AccomplishmentLedgerEntry)).toBe(
      "Led five engineers through a platform rewrite. Shipped on time",
    );
    expect(ledgerEntryUsableOnCv(entries[3] as AccomplishmentLedgerEntry)).toBe(false);
  });
});
