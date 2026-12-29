import type { ApplicationService } from "@draft-loop/application";
import { createCareerRepositories } from "@draft-loop/application/career-repositories";
import { GithubReadError } from "@draft-loop/ingestion/github-repository";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";

import { buildApi } from "./app.js";
import { type CareerRepositories, noCareerRepositories } from "./career-repository-routes.js";

const ownerToken = "owner-token-for-tests-0123456789abcdef";
const headers = { authorization: `Bearer ${ownerToken}` };
const url = "/v1/workspaces/workspace-1/career-repositories";

let app: FastifyInstance;

async function build(careerRepositories?: CareerRepositories): Promise<void> {
  app = await buildApi({
    ownerToken,
    application: {
      service: {} as ApplicationService,
      workspaceRoot: (workspaceId) => `/tenants/owner/workspaces/${workspaceId}`,
      enqueueRun: async () => undefined,
      budgetCeiling: { maxRounds: 5, maxCostUsd: 3, maxDurationMs: 1_800_000 },
      monthUsage: async () => [],
      ...(careerRepositories === undefined ? {} : { careerRepositories }),
    },
  });
}

function repositories(
  listRepositories: () => Promise<never[]>,
  queued: string[] = [],
): CareerRepositories {
  const docs = new Map<string, string>();
  const service = createCareerRepositories({
    settings: {
      read: async (root) => docs.get(root),
      write: async (root, _name, content) => void docs.set(root, content),
      remove: async (root) => docs.delete(root),
    },
    evidence: async () => ({
      contacts: ["github.com/ada-example"],
      texts: ["github.com/ada-example/tidemark"],
    }),
    reader: { listRepositories },
  });
  return {
    ...service,
    queueReads: async (workspaceId) => void queued.push(workspaceId),
    removeFacts: async () => 3,
  };
}

afterEach(async () => {
  await app.close();
});

describe("career repository routes (#4200)", () => {
  it("lists, switches and refuses what cannot be read", async () => {
    const queued: string[] = [];
    await build(repositories(async () => [], queued));
    const listed = await app.inject({ method: "GET", url, headers });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual({
      enabled: false,
      logins: ["ada-example"],
      repositories: [
        {
          name: "ada-example/tidemark",
          origin: "evidence",
          yours: true,
          enabled: true,
          facts: [],
          betterReading: false,
        },
      ],
      maximumEnabled: 10,
      searchedAt: null,
      monthLimitReached: false,
      watched: false,
    });
    const put = (payload: object) => app.inject({ method: "PUT", url, headers, payload });
    const post = (path: string, name: string) =>
      app.inject({ method: "POST", url: `${url}/${path}`, headers, payload: { name } });
    expect((await post("reads", "ada-example/tidemark")).json().error.code).toBe("reading_off");
    expect(queued).toEqual([]);
    expect((await put({ kind: "switch", enabled: true })).json()).toMatchObject({
      enabled: true,
      repositories: [{ requestedAt: expect.any(String) }],
    });
    expect(queued).toEqual(["workspace-1"]);
    expect((await post("reads", "ada-example/tidemark")).statusCode).toBe(200);
    expect(queued).toHaveLength(2);
    expect((await post("reads", "a/none")).statusCode).toBe(404);
    const reads = (names: string[]) =>
      app.inject({ method: "POST", url: `${url}/reads`, headers, payload: { names } });
    expect((await reads(["ada-example/tidemark"])).statusCode).toBe(200);
    expect(queued).toHaveLength(3);
    expect((await reads([])).statusCode).toBe(400);
    expect((await post("facts-removal", "ada-example/tidemark")).statusCode).toBe(200);
    expect((await put({ kind: "repository", name: "a/none", enabled: true })).statusCode).toBe(404);
    expect((await put({ kind: "add", address: "not an address" })).statusCode).toBe(422);
    expect((await put({ kind: "repository", name: "../x", enabled: true })).statusCode).toBe(400);
    const searched = await app.inject({ method: "POST", url: `${url}/search`, headers });
    expect(searched.json()).toMatchObject({ enabled: true, searchedAt: expect.any(String) });
  });

  it("says that GitHub is busy or down", async () => {
    for (const [code, status] of [
      ["rate-limited", 503],
      ["unavailable", 502],
    ] as const) {
      await build(
        repositories(async () => {
          throw new GithubReadError(code);
        }),
      );
      const response = await app.inject({ method: "POST", url: `${url}/search`, headers });
      expect(response.statusCode).toBe(status);
      if (status === 503) await app.close();
    }
  });

  it("answers that the feature is off", async () => {
    await build(noCareerRepositories);
    const response = await app.inject({ method: "GET", url, headers });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe("repository_facts_off");
  });
});
