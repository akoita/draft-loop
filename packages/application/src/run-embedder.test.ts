import {
  type EmbeddingModelIdentity,
  EmbeddingModelUnavailableError,
  type TextEmbedder,
} from "@draft-loop/embeddings";
import { describe, expect, it } from "vitest";
import type { EmbeddingModelState } from "./embedding-model-install.js";
import { openLocalTextEmbedder } from "./run-embedder.js";

const createFakeEmbedder = (): TextEmbedder => ({
  identity: { modelId: "fake" } as EmbeddingModelIdentity,
  embed: async () => [],
  dispose: async () => undefined,
});

describe("openLocalTextEmbedder", () => {
  const serviceWith = (state: EmbeddingModelState) => ({
    status: async () =>
      ({ state, modelDirectory: "/models/granite" }) as Awaited<
        ReturnType<import("./embedding-model-install.js").EmbeddingModelService["status"]>
      >,
  });

  it.each([
    ["absent", "model-absent"],
    ["installing", "model-absent"],
    ["corrupt", "model-corrupt"],
    ["unsupported-platform", "unsupported-platform"],
  ] as const)("maps a %s model to %s without creating an embedder", async (state, reason) => {
    let created = 0;
    const result = await openLocalTextEmbedder({
      modelRoot: "/models",
      service: serviceWith(state),
      createEmbedder: async () => {
        created += 1;
        return createFakeEmbedder();
      },
    });
    expect(result).toEqual({ ok: false, reason });
    expect(created).toBe(0);
  });

  it("opens a ready model through the injected factory", async () => {
    const embedder = createFakeEmbedder();
    const seen: string[] = [];
    const result = await openLocalTextEmbedder({
      modelRoot: "/models",
      service: serviceWith("ready"),
      createEmbedder: async (options) => {
        seen.push(options.modelDirectory);
        return embedder;
      },
    });
    expect(result).toEqual({ ok: true, embedder });
    expect(seen).toEqual(["/models/granite"]);
  });

  it("maps a model-file problem to model-corrupt and anything else to runtime-failed", async () => {
    expect(
      await openLocalTextEmbedder({
        modelRoot: "/models",
        service: serviceWith("ready"),
        createEmbedder: async () => {
          throw new EmbeddingModelUnavailableError("size-mismatch", "model.onnx");
        },
      }),
    ).toEqual({ ok: false, reason: "model-corrupt" });
    expect(
      await openLocalTextEmbedder({
        modelRoot: "/models",
        service: serviceWith("ready"),
        createEmbedder: async () => {
          throw new Error("native runtime missing");
        },
      }),
    ).toEqual({ ok: false, reason: "runtime-failed" });
  });

  it("never throws when the status check itself fails", async () => {
    expect(
      await openLocalTextEmbedder({
        modelRoot: "/models",
        service: {
          status: async () => {
            throw new Error("disk error");
          },
        },
      }),
    ).toEqual({ ok: false, reason: "runtime-failed" });
  });
});
