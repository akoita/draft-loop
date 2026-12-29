import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";

import { createApplicationsApi } from "./applications.js";
import { createWorkJournalApi, createWorkspaceApiCall } from "./client.js";
import { createRunsApi } from "./runs.js";
import { createWorkJournalMcpServer } from "./server.js";

// A fictional application with one reviewed brief among others.
const base = "http://127.0.0.1:8080/v1/workspaces/owner";
const application = {
  id: "app_fixture_0001",
  briefs: [
    { briefId: "brief_old", latestVersion: 1, status: "reviewed", createdAt: "2026-11-01T10:00Z" },
    { briefId: "brief_new", latestVersion: 3, status: "reviewed", createdAt: "2026-11-05T10:00Z" },
    { briefId: "brief_draft", latestVersion: 1, status: "draft", createdAt: "2026-11-08T10:00Z" },
  ],
};
const estimate = {
  credits: 40,
  estimateVersion: 2,
  basis: { base: 10, premium: false, highReasoning: false, roundBlocks: 3 },
  maxRounds: 3,
  authorTier: "standard",
  criticTier: "standard",
  agentSpend: { monthlyCapUsd: 5, spentThisMonthUsd: 4, remainingUsd: 1, runReservesUsd: 2 },
};

interface Request {
  readonly line: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}

function scripted(answers: Record<string, () => Response>) {
  const requests: Request[] = [];
  const config = {
    baseUrl: "http://127.0.0.1:8080",
    workspaceId: "owner",
    token: async () => "dlagent_fixture",
    fetch: (async (url: string, init: RequestInit) => {
      const line = `${init.method ?? "GET"} ${url}`;
      requests.push({
        line,
        headers: init.headers as Record<string, string>,
        body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      });
      const reply = answers[line];
      return reply === undefined ? new Response("{}", { status: 404 }) : reply();
    }) as typeof fetch,
  };
  return { config, requests };
}

const json =
  (body: unknown, status = 200) =>
  () =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function connect(config: ReturnType<typeof scripted>["config"]) {
  const call = createWorkspaceApiCall(config);
  const server = createWorkJournalMcpServer(
    createWorkJournalApi(config),
    createApplicationsApi(call),
    undefined,
    createRunsApi(call),
  );
  const client = new Client({ name: "test-host", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function parsed(result: Awaited<ReturnType<Client["callTool"]>>) {
  const [first] = result.content as { type: string; text: string }[];
  return JSON.parse(first?.text ?? "{}");
}

describe("run tools", () => {
  it("passes on the recorded evaluation of a writer below the recall bar (#3388)", async () => {
    const { config } = scripted({
      [`GET ${base}/runs/estimate`]: json({
        ...estimate,
        writerRecall: {
          authorModelId: "writer-a",
          criticModelId: "critic-a",
          rounds: 1,
          date: "2026-10-30",
          recalled: 9,
          total: 34,
          recallPercent: 26,
          barPercent: 85,
          differs: ["critic", "rounds"],
          alternativeAuthorModelIds: [],
        },
      }),
    });
    const client = await connect(config);
    const priced = await client.callTool({ name: "estimate_run", arguments: {} });
    expect((priced.structuredContent as { writer_recall_note: string }).writer_recall_note).toBe(
      "In a recorded evaluation on 2026-10-30, a CV written by writer-a (critic critic-a, 1 round) stated 9 of 34 reference accomplishments (26%). The bar is 85%. This run uses a different critic and number of rounds, so its result may differ. This is a recorded result, not a prediction; it blocks nothing.",
    );
  });

  it("say before a run that the career profile is behind the documents", async () => {
    const note = async (careerProfile?: object) => {
      const { config } = scripted({
        [`GET ${base}/runs/estimate`]: json({ ...estimate, careerProfile }),
      });
      const client = await connect(config);
      const priced = await client.callTool({ name: "estimate_run", arguments: {} });
      return (priced.structuredContent as { career_profile_note: string | null })
        .career_profile_note;
    };
    const profile = {
      version: 4,
      used: true,
      newSourceCount: 0,
      changedSourceCount: 0,
      removedSourceCount: 0,
    };
    expect(await note()).toBeNull();
    expect(await note(profile)).toBeNull();
    expect(await note({ ...profile, newSourceCount: 2 })).toContain("2 new, 0 updated, 0 removed");
    expect(await note({ ...profile, used: false })).toContain("will not use it");
  });

  it("price a run with what remains of the token's monthly cap", async () => {
    const { config, requests } = scripted({
      [`GET ${base}/runs/estimate?applicationId=app_fixture_0001`]: json(estimate),
    });
    const client = await connect(config);
    const priced = await client.callTool({
      name: "estimate_run",
      arguments: { application_id: "app_fixture_0001" },
    });
    expect(priced.structuredContent).toEqual({
      credits: 40,
      max_rounds: 3,
      author_tier: "standard",
      critic_tier: "standard",
      career_profile_note: null,
      spend: {
        monthly_cap_usd: 5,
        spent_this_month_usd: 4,
        remaining_usd: 1,
        run_reserves_usd: 2,
      },
      within_cap: false,
      writer_recall_note: null,
      revision_likely: null,
    });
    expect(requests).toHaveLength(1);
    const { tools } = await client.listTools();
    expect(tools.find((tool) => tool.name === "estimate_run")?.annotations?.readOnlyHint).toBe(
      true,
    );
    expect(tools.find((tool) => tool.name === "start_cv_run")?.annotations?.readOnlyHint).toBe(
      false,
    );
    await client.close();
  });

  it("start a run on the newest reviewed brief with an idempotency key, and nothing else", async () => {
    const { config, requests } = scripted({
      [`GET ${base}/applications/app_fixture_0001`]: json(application),
      [`POST ${base}/runs`]: json({ runId: "run_fixture1", state: "drafting" }, 201),
    });
    const client = await connect(config);
    const started = await client.callTool({
      name: "start_cv_run",
      arguments: { application_id: "app_fixture_0001" },
    });
    expect(started.structuredContent).toMatchObject({
      application_id: "app_fixture_0001",
      run_id: "run_fixture1",
      state: "drafting",
      brief_id: "brief_new",
      brief_version: 3,
    });
    const post = requests.find((request) => request.line === `POST ${base}/runs`);
    expect(post?.body).toEqual({
      applicationId: "app_fixture_0001",
      opportunityBrief: { briefId: "brief_new", version: 3 },
    });
    expect(post?.headers["idempotency-key"]).toMatch(/^[0-9a-f-]{36}$/u);
    await client.close();
  });

  describe("a retried start reuses its operation (#3790)", () => {
    /** A fake API with the run route's replay contract: one run per key and request. */
    function replayingApi() {
      const runs = new Map<string, { body: string; runId: string }>();
      let created = 0;
      const { config, requests } = scripted({
        [`GET ${base}/applications/app_fixture_0001`]: json(application),
      });
      const fetchApi = config.fetch;
      config.fetch = (async (url: string, init: RequestInit) => {
        if (`${init.method} ${url}` !== `POST ${base}/runs`) return fetchApi(url, init);
        requests.push({
          line: `POST ${url}`,
          headers: init.headers as Record<string, string>,
          body: JSON.parse(String(init.body)),
        });
        const key = (init.headers as Record<string, string>)["idempotency-key"] ?? "";
        const body = String(init.body);
        const known = runs.get(key);
        if (known !== undefined && known.body !== body) {
          return json(
            { error: { code: "idempotency_conflict", message: "Used for another request." } },
            409,
          )();
        }
        if (known === undefined) {
          created += 1;
          runs.set(key, { body, runId: `run_fixture${created}` });
        }
        return json({ runId: runs.get(key)?.runId, state: "drafting" }, 201)();
      }) as typeof fetch;
      return { config, requests, created: () => created };
    }

    it("answers an operation_id and returns the first run when it is sent again", async () => {
      const api = replayingApi();
      const client = await connect(api.config);
      const first = await client.callTool({
        name: "start_cv_run",
        arguments: { application_id: "app_fixture_0001" },
      });
      const operation = (first.structuredContent as { operation_id: string }).operation_id;
      expect(operation).toMatch(/^[0-9a-f-]{36}$/u);
      // The answer was lost: the agent retries with the same operation, twice at once.
      const retries = await Promise.all(
        [0, 1].map(() =>
          client.callTool({
            name: "start_cv_run",
            arguments: { application_id: "app_fixture_0001", operation_id: operation },
          }),
        ),
      );
      for (const retry of retries) {
        expect(retry.structuredContent).toMatchObject({
          operation_id: operation,
          run_id: "run_fixture1",
        });
      }
      expect(api.created()).toBe(1);
      const keys = api.requests
        .filter(({ line }) => line === `POST ${base}/runs`)
        .map(({ headers }) => headers["idempotency-key"]);
      expect(new Set(keys)).toEqual(new Set([operation]));
      // A deliberate new start takes no operation id and starts a second run.
      const fresh = await client.callTool({
        name: "start_cv_run",
        arguments: { application_id: "app_fixture_0001" },
      });
      expect(fresh.structuredContent).toMatchObject({ run_id: "run_fixture2" });
      await client.close();
    });

    it("refuses a reused operation once the reviewed brief changed", async () => {
      const api = replayingApi();
      const client = await connect(api.config);
      await client.callTool({
        name: "start_cv_run",
        arguments: { application_id: "app_fixture_0001", operation_id: "op-fixture-0001" },
      });
      const fetchApi = api.config.fetch;
      api.config.fetch = (async (url: string, init: RequestInit) =>
        url === `${base}/applications/app_fixture_0001`
          ? json({
              ...application,
              briefs: [
                ...application.briefs,
                {
                  briefId: "brief_newer",
                  latestVersion: 1,
                  status: "reviewed",
                  createdAt: "2026-11-09T10:00Z",
                },
              ],
            })()
          : fetchApi(url, init)) as typeof fetch;
      const changed = await (await connect(api.config)).callTool({
        name: "start_cv_run",
        arguments: { application_id: "app_fixture_0001", operation_id: "op-fixture-0001" },
      });
      expect(parsed(changed).error).toMatchObject({
        code: "operation_changed",
        retryable: false,
      });
      expect(api.created()).toBe(1);
      await client.close();
    });

    it("says to retry shortly while the first start still runs", async () => {
      const { config } = scripted({
        [`GET ${base}/applications/app_fixture_0001`]: json(application),
        [`POST ${base}/runs`]: json(
          { error: { code: "idempotency_in_progress", message: "Still running. Retry shortly." } },
          409,
        ),
      });
      const client = await connect(config);
      const busy = await client.callTool({
        name: "start_cv_run",
        arguments: { application_id: "app_fixture_0001", operation_id: "op-fixture-0001" },
      });
      expect(parsed(busy).error).toMatchObject({
        code: "idempotency_in_progress",
        retryable: true,
      });
      await client.close();
    });

    it("refuses a malformed operation id before calling the API", async () => {
      const { config, requests } = scripted({});
      const client = await connect(config);
      const refused = await client.callTool({
        name: "start_cv_run",
        arguments: { application_id: "app_fixture_0001", operation_id: "bad id" },
      });
      expect(refused.isError).toBe(true);
      expect(requests).toEqual([]);
      await client.close();
    });
  });

  it("start nothing until the candidate reviewed the job's requirements", async () => {
    const { config, requests } = scripted({
      [`GET ${base}/applications/app_fixture_0001`]: json({
        ...application,
        briefs: [application.briefs[2]],
      }),
    });
    const client = await connect(config);
    const refused = await client.callTool({
      name: "start_cv_run",
      arguments: { application_id: "app_fixture_0001" },
    });
    expect(parsed(refused).error).toMatchObject({ code: "brief_not_reviewed", retryable: false });
    expect(requests.map((request) => request.line)).toEqual([
      `GET ${base}/applications/app_fixture_0001`,
    ]);
    await client.close();
  });

  it("say a spent cap waits for next month instead of retrying", async () => {
    const { config } = scripted({
      [`GET ${base}/applications/app_fixture_0001`]: json(application),
      [`POST ${base}/runs`]: json(
        {
          error: {
            code: "agent_spend_cap_reached",
            message: "This agent token has reserved $4.00 of its $5.00 monthly cap.",
          },
        },
        429,
      ),
    });
    const client = await connect(config);
    const refused = await client.callTool({
      name: "start_cv_run",
      arguments: { application_id: "app_fixture_0001" },
    });
    expect(refused.isError).toBe(true);
    expect(parsed(refused).error).toMatchObject({
      code: "agent_spend_cap_reached",
      retryable: false,
    });
    await client.close();
  });
});
