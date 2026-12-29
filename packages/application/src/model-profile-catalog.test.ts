import type { AgentRole } from "@draft-loop/domain";
import { describe, expect, it } from "vitest";
import {
  getModelProfilePreset,
  isContentRetainedPreset,
  listModelProfileCatalog,
  listModelProfilePresets,
  ModelProfileCatalogError,
} from "./model-profile-catalog.js";
import { defaultModelProfileRegistry } from "./model-profiles.js";

describe("model profile catalog", () => {
  it("lists only active curated profiles with bounded API price scope and explicit status", () => {
    const catalog = listModelProfileCatalog();
    const byId = new Map(
      catalog.map((entry) => [`${entry.profile.id}@${entry.profile.version}`, entry]),
    );

    expect(catalog.map(({ profile }) => `${profile.id}@${profile.version}`)).toEqual([
      "economy-anthropic-author@5",
      "economy-openai-critic@1",
      "economy-anthropic-author@7",
      "balanced-openai-critic@1",
      "standard-anthropic-author@2",
      "standard-openai-critic@3",
      "standard-anthropic-author@3",
      "premium-openai-critic@2",
      "standard-anthropic-critic@1",
      "balanced-anthropic-critic@2",
      "standard-anthropic-critic@2",
      "balanced-google-author@2",
      "standard-google-author@1",
      "dev-deepinfra-glm-author@1",
      "dev-google-gemini-author@2",
      "dev-mistral-author@2",
      "dev-mistral-nano-author@1",
      "standard-google-argon-author@1",
      "economy-anthropic-author@6",
      "balanced-anthropic-critic@1",
      "standard-openai-critic@2",
    ]);
    const inputCaps: Record<string, number> = {
      "balanced-google-author@2": 1000000,
      "dev-mistral-author@2": 1000000,
      "dev-mistral-nano-author@1": 1000000,
      "standard-anthropic-author@2": 1000000,
      "economy-anthropic-author@6": 1000000,
      "economy-anthropic-author@5": 1000000,
      "economy-openai-critic@1": 272000,
      "standard-openai-critic@2": 272000,
      "balanced-openai-critic@1": 272000,
      "balanced-anthropic-critic@1": 1000000,
      "standard-anthropic-critic@1": 1000000,
      "economy-anthropic-author@7": 1000000,
      "standard-anthropic-author@3": 1000000,
      "balanced-anthropic-critic@2": 1000000,
      "standard-anthropic-critic@2": 1000000,
      "standard-openai-critic@3": 272000,
      "premium-openai-critic@2": 272000,
    };
    for (const entry of catalog) {
      expect(entry).toMatchObject({
        qualityStatus: "unvalidated",
        availabilityStatus: "not-checked",
        apiPricing: {
          maxInputTokens: inputCaps[`${entry.profile.id}@${entry.profile.version}`] ?? 200000,
          scope: "standard-uncached-text-api",
        },
      });
      expect(entry.sources.length).toBeGreaterThan(0);
      expect(entry.sources.every((source) => source.startsWith("https://"))).toBe(true);
      const reviewDates: Record<string, string> = {
        "balanced-google-author@2": "2026-12-23",
        "standard-google-author@1": "2026-11-12",
        "standard-google-argon-author@1": "2026-11-12",
        "dev-deepinfra-glm-author@1": "2026-10-02",
        "dev-google-gemini-author@2": "2026-10-04",
        "dev-mistral-author@2": "2026-12-23",
        "dev-mistral-nano-author@1": "2026-12-23",
        "economy-anthropic-author@6": "2026-11-01",
        "economy-anthropic-author@5": "2026-11-01",
        "economy-openai-critic@1": "2026-10-23",
        "standard-anthropic-author@1": "2026-11-01",
        "standard-anthropic-author@2": "2026-11-01",
        "standard-openai-critic@2": "2026-10-23",
        "balanced-openai-critic@1": "2026-10-28",
        "balanced-anthropic-critic@1": "2026-11-01",
        "standard-anthropic-critic@1": "2026-10-30",
        "economy-anthropic-author@7": "2026-12-29",
        "standard-anthropic-author@3": "2026-12-29",
        "balanced-anthropic-critic@2": "2026-12-29",
        "standard-anthropic-critic@2": "2026-12-29",
        "standard-openai-critic@3": "2026-12-29",
        "premium-openai-critic@2": "2026-12-29",
      };
      expect(entry.reviewedAt).toBe(
        reviewDates[`${entry.profile.id}@${entry.profile.version}`] ?? "2026-09-30",
      );
    }

    expect(
      Object.fromEntries(
        catalog.map(({ profile, apiPricing }) => [
          `${profile.id}@${profile.version}`,
          [apiPricing.inputUsdPerMillion, apiPricing.outputUsdPerMillion],
        ]),
      ),
    ).toEqual({
      "economy-anthropic-author@5": [0.5, 2.5],
      "economy-openai-critic@1": [0.1, 0.5],
      "economy-anthropic-author@6": [2, 10],
      "balanced-openai-critic@1": [1, 5],
      "standard-anthropic-author@2": [4, 20],
      "standard-openai-critic@2": [2, 10],
      "standard-anthropic-critic@1": [4, 20],
      "balanced-anthropic-critic@1": [2, 10],
      "balanced-google-author@2": [1.5, 7.5],
      "standard-google-author@1": [4, 20],
      "dev-deepinfra-glm-author@1": [0.15, 0.5],
      "dev-google-gemini-author@2": [0.75, 3.75],
      "dev-mistral-author@2": [0.21, 0.6],
      "dev-mistral-nano-author@1": [0.105, 0.3],
      "standard-google-argon-author@1": [4, 20],
      "economy-anthropic-author@7": [2, 10],
      "standard-anthropic-author@3": [4, 20],
      "balanced-anthropic-critic@2": [2, 10],
      "standard-anthropic-critic@2": [4, 20],
      "standard-openai-critic@3": [2, 10],
      "premium-openai-critic@2": [8, 40],
    });
    expect(
      Object.fromEntries(
        catalog.map(({ profile, apiPricing }) => [
          `${profile.id}@${profile.version}`,
          [apiPricing.cacheReadUsdPerMillion, apiPricing.cacheWriteUsdPerMillion],
        ]),
      ),
    ).toMatchObject({
      "economy-anthropic-author@5": [0.05, 0.625],
      "economy-anthropic-author@6": [0.1, 2.5],
      "standard-anthropic-author@2": [0.2, 5],
      "standard-anthropic-critic@1": [0.2, 8],
      "balanced-anthropic-critic@1": [0.1, 4],
      "economy-openai-critic@1": [0.01, 0.125],
      "standard-openai-critic@2": [0.1, 2.5],
      "balanced-openai-critic@1": [0.05, 1.25],
      "premium-openai-critic@2": [0.4, 10],
    });
    expect(byId.get("economy-anthropic-author@5")?.sources).toEqual([
      "https://platform.claude.com/docs/en/about-claude/models/overview",
      "https://platform.claude.com/docs/en/about-claude/pricing",
      "https://platform.claude.com/docs/en/build-with-claude/effort",
    ]);
    expect(byId.get("economy-anthropic-author@6")).toMatchObject({
      profile: { provider: "anthropic", modelId: "claude-sonnet-5-5", roles: ["author"] },
      sources: [
        "https://platform.claude.com/docs/en/models/sonnet-5-5/overview",
        "https://platform.claude.com/docs/en/about-claude/pricing",
        "https://platform.claude.com/docs/en/build-with-claude/effort",
      ],
      apiPricing: { maxInputTokens: 1000000 },
    });
    expect(
      defaultModelProfileRegistry.resolve("economy-anthropic-author", 6, "author").modelId,
    ).toBe("claude-sonnet-5-5");
    expect(byId.get("standard-anthropic-author@2")?.sources).toEqual([
      "https://platform.claude.com/docs/en/models/overview",
      "https://platform.claude.com/docs/en/about-claude/pricing",
      "https://platform.claude.com/docs/en/build-with-claude/effort",
    ]);
    expect(byId.get("standard-openai-critic@2")?.sources).toEqual([
      "https://developers.openai.com/api/docs/models/gpt-6.1-sol",
    ]);
    expect(byId.get("balanced-openai-critic@1")).toMatchObject({
      profile: { provider: "openai", modelId: "gpt-6.1-terra", roles: ["critic"] },
      sources: ["https://developers.openai.com/api/docs/models/gpt-6.1-terra"],
    });
    expect(byId.get("dev-deepinfra-glm-author@1")?.sources).toEqual([
      "https://deepinfra.com/zai-org/GLM-5.3-Flash/api",
      "https://deepinfra.com/blog/glm-5-3-flash-deepinfra",
    ]);
    expect(byId.get("dev-google-gemini-author@2")?.sources).toEqual([
      "https://ai.google.dev/gemini-api/docs/pricing",
      "https://ai.google.dev/gemini-api/docs/models",
    ]);
    expect(byId.get("dev-google-gemini-author@2")).toMatchObject({
      profile: {
        provider: "google",
        modelId: "gemini-3.8-flash",
        roles: ["author"],
        runtime: { effort: "low", maxOutputTokens: 32768, thinking: { mode: "provider-default" } },
      },
    });
    expect(byId.get("dev-mistral-author@2")?.sources).toEqual([
      "https://docs.mistral.ai/models/mistral-5-flash",
      "https://mistral.ai/news/mistral-5/",
    ]);
    expect(byId.get("dev-mistral-author@2")).toMatchObject({
      profile: {
        provider: "mistral",
        modelId: "mistral-5-flash",
        roles: ["author"],
        runtime: {
          effort: "high",
          maxOutputTokens: 32768,
          thinking: { mode: "provider-default" },
        },
      },
      apiPricing: { maxInputTokens: 1000000 },
    });
    expect(byId.get("dev-mistral-nano-author@1")?.profile.modelId).toBe("mistral-5-nano");
    expect(catalog.filter(({ profile }) => profile.id === "economy-openai-critic")).toHaveLength(1);
    expect(byId.get("dev-deepinfra-glm-author@1")).toMatchObject({
      profile: {
        provider: "zai",
        modelId: "zai-org/GLM-5.3-Flash",
        roles: ["author"],
        runtime: { effort: "low", maxOutputTokens: 32768, thinking: { mode: "provider-default" } },
      },
    });
  });

  it("returns detached catalog, nested metadata, and profile snapshots", () => {
    const catalog = listModelProfileCatalog();
    const first = catalog[0];
    if (first === undefined) throw new Error("Expected catalog entries.");

    (first.profile.roles as AgentRole[]).push("critic");
    (first.profile.runtime.thinking as unknown as { maxTokens: number }).maxTokens = 1;
    (first.sources as string[])[0] = "https://untrusted.invalid/changed";
    (first.apiPricing as { inputUsdPerMillion: number }).inputUsdPerMillion = 999;
    catalog.pop();

    const next = listModelProfileCatalog();
    expect(next).toHaveLength(21);
    expect(next[0]).toMatchObject({
      profile: {
        id: "economy-anthropic-author",
        roles: ["author"],
        version: 5,
        modelId: "claude-haiku-5-5",
        runtime: { thinking: { mode: "provider-default" } },
      },
      sources: [
        "https://platform.claude.com/docs/en/about-claude/models/overview",
        "https://platform.claude.com/docs/en/about-claude/pricing",
        "https://platform.claude.com/docs/en/build-with-claude/effort",
      ],
      apiPricing: { inputUsdPerMillion: 0.5, outputUsdPerMillion: 2.5, maxInputTokens: 1000000 },
    });
    expect(
      defaultModelProfileRegistry.resolve("legacy-anthropic-author", 1, "author").roles,
    ).toEqual(["author"]);
  });

  it("lists opt-in economy, balanced, standard, Anthropic-only, and development GLM, Gemini, and Mistral exact, role-safe presets", () => {
    const presets = listModelProfilePresets();

    expect(presets).toEqual([
      {
        id: "economy",
        label: "Economy — unvalidated",
        tier: "economy",
        author: { id: "economy-anthropic-author", version: 5 },
        critic: { id: "economy-openai-critic", version: 1 },
      },
      {
        id: "balanced",
        label: "Balanced — unvalidated",
        tier: "standard",
        author: { id: "economy-anthropic-author", version: 7 },
        critic: { id: "balanced-openai-critic", version: 1 },
      },
      {
        id: "standard",
        label: "Standard — unvalidated",
        tier: "standard",
        author: { id: "standard-anthropic-author", version: 2 },
        critic: { id: "standard-openai-critic", version: 3 },
      },
      {
        id: "standard-opus-5-6",
        label: "Standard — unvalidated",
        tier: "standard",
        author: { id: "standard-anthropic-author", version: 3 },
        critic: { id: "standard-openai-critic", version: 3 },
        replaces: "standard",
      },
      {
        id: "high-standard",
        label: "High standard — unvalidated",
        tier: "premium",
        author: { id: "standard-anthropic-author", version: 3 },
        critic: { id: "premium-openai-critic", version: 2 },
      },
      {
        id: "balanced-anthropic",
        label: "Balanced, Anthropic only — unvalidated",
        tier: "standard",
        author: { id: "economy-anthropic-author", version: 7 },
        critic: { id: "standard-anthropic-critic", version: 1 },
      },
      {
        id: "standard-anthropic",
        label: "Standard, Anthropic only — unvalidated",
        tier: "standard",
        author: { id: "standard-anthropic-author", version: 2 },
        critic: { id: "balanced-anthropic-critic", version: 2 },
      },
      {
        id: "balanced-anthropic-opus-5-6",
        label: "Balanced, Anthropic only — unvalidated",
        tier: "standard",
        author: { id: "economy-anthropic-author", version: 7 },
        critic: { id: "standard-anthropic-critic", version: 2 },
        replaces: "balanced-anthropic",
      },
      {
        id: "standard-anthropic-opus-5-6",
        label: "Standard, Anthropic only — unvalidated",
        tier: "standard",
        author: { id: "standard-anthropic-author", version: 3 },
        critic: { id: "balanced-anthropic-critic", version: 2 },
        replaces: "standard-anthropic",
      },
      {
        id: "balanced-google",
        label: "Balanced, Google writer — unvalidated",
        tier: "standard",
        author: { id: "balanced-google-author", version: 2 },
        critic: { id: "balanced-openai-critic", version: 1 },
      },
      {
        id: "standard-google",
        label: "Standard, Google writer — unvalidated",
        tier: "standard",
        author: { id: "standard-google-author", version: 1 },
        critic: { id: "standard-openai-critic", version: 3 },
      },
      {
        id: "development-glm",
        label: "Development — GLM Flash — unvalidated",
        tier: "economy",
        author: { id: "dev-deepinfra-glm-author", version: 1 },
        critic: { id: "economy-openai-critic", version: 1 },
      },
      {
        id: "development-gemini",
        label: "Development — Gemini Flash — unvalidated",
        tier: "economy",
        author: { id: "dev-google-gemini-author", version: 2 },
        critic: { id: "economy-openai-critic", version: 1 },
      },
      {
        id: "development-mistral",
        label: "Development — Mistral 5 Flash (preview) — unvalidated",
        tier: "economy",
        author: { id: "dev-mistral-author", version: 2 },
        critic: { id: "economy-openai-critic", version: 1 },
      },
      {
        id: "development-mistral-nano",
        label: "Development — Mistral 5 Nano (preview) — unvalidated",
        tier: "economy",
        author: { id: "dev-mistral-nano-author", version: 1 },
        critic: { id: "economy-openai-critic", version: 1 },
      },
    ]);
    for (const preset of presets) {
      expect(
        defaultModelProfileRegistry.resolve(preset.author.id, preset.author.version, "author")
          .roles,
      ).toContain("author");
      expect(
        defaultModelProfileRegistry.resolve(preset.critic.id, preset.critic.version, "critic")
          .roles,
      ).toContain("critic");
    }
    expect(
      defaultModelProfileRegistry.resolve(getModelProfilePreset("economy").critic.id, 1, "critic")
        .modelId,
    ).toBe("gpt-6-luna");

    const mutable = getModelProfilePreset("economy");
    (mutable.author as { id: string }).id = "modified";
    expect(getModelProfilePreset("economy").author.id).toBe("economy-anthropic-author");
  });

  it("keeps retired exact versions resolvable without listing them as current profiles", () => {
    expect(
      defaultModelProfileRegistry.resolve("legacy-anthropic-author", 1, "author").modelId,
    ).toBe("claude-sonnet-4-5");
    expect(defaultModelProfileRegistry.resolve("standard-openai-critic", 1, "critic").modelId).toBe(
      "gpt-6-sol",
    );
    expect(
      listModelProfileCatalog().some(({ profile }) => profile.id === "legacy-anthropic-author"),
    ).toBe(false);
    expect(listModelProfileCatalog().some(({ profile }) => profile.modelId === "gpt-6-astra")).toBe(
      false,
    );
    expect(() => getModelProfilePreset("premium")).toThrowError(
      new ModelProfileCatalogError("unknown-preset"),
    );
  });

  it("offers the newest Claude and Sol models as choices at the rates of the ones before them", () => {
    const catalog = listModelProfileCatalog();
    const entryFor = (id: string, version: number) =>
      catalog.find(({ profile }) => profile.id === id && profile.version === version);
    for (const [id, version, before, modelId] of [
      ["economy-anthropic-author", 7, 6, "claude-sonnet-5-6"],
      ["standard-anthropic-author", 3, 2, "claude-opus-5-6"],
      ["balanced-anthropic-critic", 2, 1, "claude-sonnet-5-6"],
      ["standard-anthropic-critic", 2, 1, "claude-opus-5-6"],
      ["standard-openai-critic", 3, 2, "gpt-6.2-sol"],
    ] as const) {
      const entry = entryFor(id, version);
      const previous = entryFor(id, before);
      expect(entry?.profile).toEqual({ ...previous?.profile, version, modelId });
      expect(entry?.apiPricing).toEqual(previous?.apiPricing);
    }
  });

  it("keeps a preset without Claude Opus 5.6 behind each one that replaces it", () => {
    const presets = listModelProfilePresets();
    const byId = new Map(presets.map((preset) => [preset.id, preset]));
    const replacing = presets.filter(({ replaces }) => replaces !== undefined);

    expect(replacing).toHaveLength(3);
    for (const preset of replacing) {
      const replaced = byId.get(preset.replaces ?? preset.id);
      expect(replaced?.label).toBe(preset.label);
      expect(isContentRetainedPreset(preset)).toBe(true);
      expect(replaced === undefined || isContentRetainedPreset(replaced)).toBe(false);
    }
  });

  it("rejects unknown preset ids with fixed, non-echoing errors", () => {
    expect(() => getModelProfilePreset("private-preset-name")).toThrowError(
      new ModelProfileCatalogError("unknown-preset"),
    );
    try {
      getModelProfilePreset("private-preset-name");
    } catch (error) {
      expect((error as Error).message).not.toContain("private-preset-name");
    }
  });
});
