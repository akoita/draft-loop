import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { URL } from "node:url";

import {
  resetReviewerWorkspace,
  reviewerCareer,
  reviewerJobs,
  reviewerOptionsFromEnvironment,
} from "./reviewer-workspace.mjs";

const options = {
  apiUrl: "https://api.example",
  ownerToken: "owner",
  issuer: "https://auth.example/realms/r",
  clientId: "draft-loop-smoke",
  username: "reviewer",
  password: "pw",
  email: "reviewer@example.invalid",
  organisationId: "directory-review",
};

/** A fake API that answers each route the script calls and records the calls. */
function fakeApi({ existing = ["review-old"], runStates = ["running", "awaiting-approval"] } = {}) {
  const calls = [];
  let briefs = 0;
  let applications = 0;
  const json = (status, body) => new globalThis.Response(JSON.stringify(body), { status });
  const fetch = async (url, init = {}) => {
    const { pathname } = new URL(url);
    const method = init.method ?? "GET";
    const token = init.headers?.authorization;
    calls.push({ method, pathname, token, body: init.body });
    if (pathname.endsWith("/protocol/openid-connect/token")) {
      return json(200, { access_token: "member", expires_in: 300 });
    }
    if (pathname === "/v1/operator/organisations") return json(409, {});
    if (pathname.endsWith("/plan")) return json(200, {});
    if (pathname === "/v1/workspaces") {
      return json(200, { workspaces: existing.map((id) => ({ id })) });
    }
    if (method === "DELETE") return json(202, {});
    if (method === "PUT" && /^\/v1\/workspaces\/[^/]+$/u.test(pathname)) return json(201, {});
    if (pathname.endsWith("/consents")) return json(201, {});
    if (pathname === "/v1/knowledge-bases") return json(201, { id: "kb-1" });
    if (pathname.endsWith("/sources")) return json(201, {});
    if (pathname.endsWith("/knowledge-selection")) return json(200, {});
    if (pathname.endsWith("/applications")) return json(201, { id: `app-${++applications}` });
    if (pathname.endsWith("/opportunities")) {
      return json(201, { brief: { id: `brief-${++briefs}`, version: 1 } });
    }
    if (method === "PATCH") return json(200, { brief: { version: 2 } });
    if (pathname.endsWith("/review") && method === "POST") {
      return json(200, { brief: { id: pathname.split("/").at(-2), version: 3 } });
    }
    if (pathname.endsWith("/runs")) return json(201, { runId: "run-1" });
    if (pathname.endsWith("/runs/run-1"))
      return json(200, { state: runStates.shift() ?? "awaiting-approval" });
    if (pathname.endsWith("/runs/run-1/review")) {
      return json(200, {
        findings: [
          { id: "f-1", severity: "error" },
          { id: "f-2", severity: "warning" },
        ],
      });
    }
    if (pathname.includes("/findings/")) return json(200, {});
    if (pathname.endsWith("/approve")) return json(200, { state: "approved" });
    if (pathname.endsWith("/exports")) return json(201, { id: "export-1" });
    return json(404, { error: { code: "not_found" } });
  };
  return { fetch, calls };
}

const quiet = { wait: async () => {}, log: () => {}, now: () => new Date("2026-12-03T01:02:03Z") };

describe("reviewer workspace", () => {
  it("erases the reviewer's workspaces, then seeds a fixture workspace with a Markdown CV", async () => {
    const api = fakeApi();
    const result = await resetReviewerWorkspace(options, { ...quiet, fetch: api.fetch });
    assert.deepEqual(result, {
      workspaceId: "review-20261203-0102",
      applications: ["app-1", "app-2", "app-3"],
      exportId: "export-1",
    });
    const erase = api.calls.find((call) => call.method === "DELETE");
    assert.equal(erase.pathname, "/v1/workspaces/review-old");
    assert.deepEqual(JSON.parse(erase.body), { confirm: "review-old" });
    const created = api.calls.find(
      (call) => call.method === "PUT" && call.pathname === "/v1/workspaces/review-20261203-0102",
    );
    assert.deepEqual(JSON.parse(created.body), { fixtureMode: true });
    const exported = api.calls.find((call) => call.pathname.endsWith("/exports"));
    assert.deepEqual(JSON.parse(exported.body), { format: "markdown" });
    // The operator token only reaches operator routes; everything else is the reviewer's own.
    for (const call of api.calls) {
      if (call.pathname.startsWith("/v1/operator/")) assert.equal(call.token, "Bearer owner");
      else if (call.pathname.startsWith("/v1/")) assert.equal(call.token, "Bearer member");
    }
    const added = api.calls.find((call) => call.pathname.endsWith("/applications"));
    assert.deepEqual(JSON.parse(added.body), {
      name: reviewerJobs[0].name,
      jobText: reviewerJobs[0].posting,
    });
    // A brief that belongs to an application runs only under that application.
    const run = api.calls.find((call) => call.pathname.endsWith("/runs"));
    assert.deepEqual(JSON.parse(run.body), {
      applicationId: "app-1",
      opportunityBrief: { briefId: "brief-1", version: 3 },
    });
    const decisions = api.calls
      .filter((call) => call.pathname.includes("/findings/"))
      .map((call) => JSON.parse(call.body).decision);
    assert.deepEqual(decisions, ["overridden", "accepted"]);
  });

  it("stops when the run never reaches review", async () => {
    const api = fakeApi({ runStates: Array(5).fill("running") });
    await assert.rejects(
      resetReviewerWorkspace(options, { ...quiet, fetch: api.fetch, reviewAttempts: 3 }),
      /stayed running/u,
    );
  });

  it("holds only synthetic text", () => {
    assert.match(reviewerCareer, /Alex Example/u);
    for (const job of reviewerJobs) assert.match(job.name, /Example|Contoso|Fabrikam/u);
  });

  it("names every missing setting", () => {
    assert.throws(
      () => reviewerOptionsFromEnvironment({ DRAFT_LOOP_API_URL: "https://api.example" }),
      /DRAFT_LOOP_OWNER_TOKEN.*DRAFT_LOOP_REVIEWER_EMAIL/u,
    );
  });
});
