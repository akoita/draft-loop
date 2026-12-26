import type { ApplicationService } from "@draft-loop/application";
import {
  type CareerRepositoriesService,
  createCareerRepositories,
} from "@draft-loop/application/career-repositories";
import { GithubReadError } from "@draft-loop/ingestion/github-repository";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";

import { buildApi } from "./app.js";
import { noCareerRepositories } from "./career-repository-routes.js";

const ownerToken = "owner-token-for-tests-0123456789abcdef";
const headers = { authorization: `Bearer ${ownerToken}` };
const url = "/v1/workspaces/workspace-1/career-repositories";

let app: FastifyInstance;

async function build(careerRepositories?: CareerRepositoriesService): Promise<void> {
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

function repositories(listRepositories: () => Promise<never[]>): CareerRepositoriesService {
  const docs = new Map<string, string>();
  return createCareerRepositories({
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
}

afterEach(async () => {
  await app.close();
});

describe("career repository routes (#4200)", () => {
  it("lists, switches and refuses what cannot be read", async () => {
    await build(repositories(async () => []));
    const listed = await app.inject({ method: "GET", url, headers });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual({
      enabled: false,
      logins: ["ada-example"],
      repositories: [
        { name: "ada-example/tidemark", origin: "evidence", yours: true, enabled: true },
      ],
      maximumEnabled: 10,
      searchedAt: null,
    });
    const put = (payload: object) => app.inject({ method: "PUT", url, headers, payload });
    expect((await put({ kind: "switch", enabled: true })).json()).toMatchObject({ enabled: true });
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
