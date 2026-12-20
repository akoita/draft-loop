import { CallCostBudgetError } from "@draft-loop/orchestrator";
import { createMemoryFactSuggestionStore } from "@draft-loop/storage/fact-suggestions";
import Fastify, { type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type ProjectNameRoutesOptions, registerProjectNameRoutes } from "./project-name-routes.js";

const url = "/v1/workspaces/owner/profiles/profile-1/project-names";

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const allowed = {
  current: async () => ({
    "provider-transmission": { action: "granted", providers: ["anthropic"] },
  }),
};

const passage = "Harbour Desk is a booking service for small ports, built with two volunteers.";
const facts = [
  {
    id: "fact-1",
    category: "project",
    subjectId: "subject-harbour",
    field: "description",
    value: "a booking service for small ports",
    provenance: [{ kind: "candidate-provided", quote: passage }],
  },
  {
    id: "fact-2",
    category: "project",
    subjectId: "subject-tides",
    field: "description",
    value: "a tide table reader",
    provenance: [{ kind: "candidate-provided", quote: "I wrote a tide table reader in Rust." }],
  },
];

const answer = (names: unknown) => async () => ({
  output: { names },
  modelId: "claude-haiku-5-5",
  usage: { inputTokens: 400, outputTokens: 20 },
  cost: { estimatedUsd: 0.001 },
});

async function api(
  overrides: {
    readonly execute?: (request: unknown) => Promise<unknown>;
    readonly consents?: unknown;
    readonly route?: boolean;
    readonly profile?: boolean;
    readonly facts?: readonly unknown[];
    readonly store?: ReturnType<typeof createMemoryFactSuggestionStore>;
    /** A body for the answers route; absent calls the naming pass. */
    readonly answer?: unknown;
  } = {},
) {
  const store = overrides.store ?? createMemoryFactSuggestionStore();
  const execute = vi.fn(overrides.execute ?? answer([{ id: "p1", name: "Harbour Desk" }]));
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerProjectNameRoutes(app, {
    service: {
      readWorkspace: async () => ({ id: "workspace-0001" }),
      getCanonicalCandidateProfile: async () =>
        overrides.profile === false
          ? undefined
          : { profile: { id: "profile-1", version: 3, facts: overrides.facts ?? facts } },
    },
    workspaceRoot: (workspaceId: string) => workspaceId,
    store,
    material: {
      route: overrides.route === false ? undefined : () => ({ execute }),
      allowProviderData: true,
    },
    now: () => new Date("2026-12-20T09:00:00.000Z"),
    ...(overrides.consents === null ? {} : { consents: overrides.consents ?? allowed }),
  } as unknown as ProjectNameRoutesOptions);
  const response = await app.inject({
    method: "POST",
    url: overrides.answer === undefined ? url : `${url}/answers`,
    ...(overrides.answer === undefined ? {} : { payload: overrides.answer as never }),
  });
  return { status: response.statusCode, body: response.json(), execute, store };
}

describe("project names route", () => {
  it("files one pending suggestion per name a project's passages state", async () => {
    const { status, body, store, execute } = await api();

    expect(status).toBe(200);
    expect(body).toEqual({
      profileVersion: 3,
      unnamedProjects: 2,
      readProjects: 2,
      suggested: 1,
      alreadySuggested: 0,
      model: { provider: "anthropic", model: "claude-haiku-5-5" },
      promptVersion: "project-names-v1",
      costUsd: 0.001,
    });
    expect(execute).toHaveBeenCalledTimes(1);
    const filed = await store.list("owner", { profileId: "profile-1", limit: 10 });
    expect(filed).toHaveLength(1);
    expect(filed[0]).toMatchObject({
      profileId: "profile-1",
      baseVersionId: "version-3",
      change: {
        kind: "add",
        category: "project",
        subjectId: "subject-harbour",
        field: "name",
        value: "Harbour Desk",
      },
      quote: passage,
      speaker: "candidate",
      origin: { kind: "project-naming" },
      status: "pending",
      createdAt: "2026-12-20T09:00:00.000Z",
    });
  });

  it("does not file the same name twice", async () => {
    const first = await api();
    await app?.close();
    const second = await api({ store: first.store });

    expect(second.body).toMatchObject({ suggested: 0, alreadySuggested: 1 });
    expect(await first.store.list("owner", { profileId: "profile-1", limit: 10 })).toHaveLength(1);
  });

  it("files nothing for a name the passages do not state", async () => {
    const { body, store } = await api({ execute: answer([{ id: "p2", name: "TideKit" }]) });

    expect(body).toMatchObject({ suggested: 0, alreadySuggested: 0 });
    expect(await store.list("owner", { profileId: "profile-1", limit: 10 })).toEqual([]);
  });

  it("makes no call when every project is named", async () => {
    const named = [
      ...facts.slice(0, 1),
      { ...facts[0], id: "fact-3", field: "name", value: "Harbour Desk" },
    ];
    const { status, body, execute } = await api({ facts: named });

    expect(status).toBe(200);
    expect(body).toMatchObject({ unnamedProjects: 0, suggested: 0, model: null, costUsd: 0 });
    expect(execute).not.toHaveBeenCalled();
  });

  it("answers 404 without the profile and 503 without a model", async () => {
    expect((await api({ profile: false })).status).toBe(404);
    await app?.close();
    expect((await api({ route: false })).status).toBe(503);
  });

  it("answers 409 without the consent to send material, before any call", async () => {
    const { status, body, execute } = await api({ consents: { current: async () => ({}) } });

    expect(status).toBe(409);
    expect(body.error.code).toBe("consent_required");
    expect(execute).not.toHaveBeenCalled();
  });

  it("answers 409 when the call could pass the cost cap", async () => {
    const { status, body, store } = await api({
      execute: async () => {
        throw new CallCostBudgetError(1, 0.25);
      },
    });

    expect(status).toBe(409);
    expect(body.error.code).toBe("cost_cap_reached");
    expect(await store.list("owner", { profileId: "profile-1", limit: 10 })).toEqual([]);
  });

  it("files the name a person types for an unnamed project, with no model call", async () => {
    const answer = { subjectId: "subject-tides", name: " TideKit " };
    const { status, body, store, execute } = await api({ answer });

    expect(status).toBe(200);
    expect(execute).not.toHaveBeenCalled();
    const [filed] = await store.list("owner", { profileId: "profile-1", limit: 10 });
    expect(body).toEqual({ suggestionId: filed?.id });
    expect(filed).toMatchObject({
      change: {
        kind: "add",
        category: "project",
        subjectId: "subject-tides",
        field: "name",
        value: "TideKit",
      },
      quote: "TideKit",
      speaker: "candidate",
      origin: { kind: "project-naming" },
      status: "pending",
    });
    // The same answer again returns the suggestion that waits.
    await app?.close();
    const again = await api({ answer, store });
    expect(again.body).toEqual({ suggestionId: filed?.id });
  });

  it("refuses an answer for a subject that is not an unnamed project, and a secret", async () => {
    const unknown = await api({ answer: { subjectId: "subject-other", name: "TideKit" } });
    expect([unknown.status, unknown.body.error.code]).toEqual([404, "not_found"]);
    await app?.close();
    const secret = await api({
      answer: { subjectId: "subject-tides", name: "sk-ant-api03-abcdefghijklmnopqrstuvwxyz012345" },
    });
    expect([secret.status, secret.body.error.code]).toEqual([422, "secret_like_content"]);
  });
});
