import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import { createCli } from "./index.js";

// Synthetic units only: fictional projects, refs and people.
function unit(id: string, overrides: Record<string, unknown> = {}) {
  return {
    schema_version: "workprint-unit-v1",
    id,
    title: "Fixed flaky booking export in the Fernhill site",
    summary:
      "The nightly booking export failed one run in ten because two jobs wrote the same file.",
    project: { name: "Fernhill bookings" },
    started_at: "2026-11-02T09:00:00Z",
    ended_at: "2026-11-03T17:30:00Z",
    outcome: "fixed",
    skills: ["TypeScript", "typescript", "Cron"],
    proof: [
      { type: "agent_trace", ref: "trace-1" },
      { type: "test_run", ref: "pnpm test export" },
    ],
    contribution: { person: "Found the race and chose the lock file.", agent: "agent" },
    review: { state: "kept", decided_at: "2026-11-04T08:00:00Z" },
    redaction: { rules_version: "1", scanned_at: "2026-11-04T08:00:00Z", findings: 0 },
    created_at: "2026-11-03T18:00:00Z",
    ...overrides,
  };
}

const grantToken = "wpg_fixture_token";

/** A synthetic `workprint serve` on a loopback port. */
async function workprintStub(units: unknown[]): Promise<{ url: string; reads: number }> {
  const state = { url: "", reads: 0 };
  const server = createServer((request, response) => {
    response.setHeader("content-type", "application/json");
    if (request.headers.authorization !== `Bearer ${grantToken}`) {
      response.statusCode = 401;
      response.end(JSON.stringify({ error: "give an active grant token as a Bearer token" }));
      return;
    }
    state.reads += 1;
    response.end(
      JSON.stringify({ grant: { id: "grant_fixture", service: "redakloop", scope: {} }, units }),
    );
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  state.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return state;
}

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

/** A fake Redakloop journal that answers duplicate for a dedupe key it has seen. */
function journal(known: string[] = []) {
  const keys = new Set(known);
  const posted: Record<string, unknown>[] = [];
  const fetchImpl = async (input: string, init: RequestInit): Promise<Response> => {
    const url = new URL(input);
    if (url.hostname === "127.0.0.1" && url.pathname === "/v1/units") return fetch(input, init);
    const headers = init.headers as Record<string, string>;
    if (headers.authorization !== "Bearer fixture-token") {
      return Response.json({ error: { code: "unauthorized" } }, { status: 401 });
    }
    if (url.pathname !== "/v1/workspaces/owner/work-journal/notes" || init.method !== "POST") {
      return Response.json({ error: { code: "not_found" } }, { status: 404 });
    }
    const body = JSON.parse(String(init.body)) as { dedupe_key: string };
    posted.push(body);
    if (keys.has(body.dedupe_key)) {
      return Response.json({ status: "duplicate", possible_duplicate_of: [], message: "Seen." });
    }
    keys.add(body.dedupe_key);
    return Response.json(
      {
        status: "pending",
        note_id: `wjn_fixture_${String(keys.size).padStart(4, "0")}`,
        possible_duplicate_of: [],
        message: "Filed.",
      },
      { status: 201 },
    );
  };
  return { fetch: fetchImpl, posted };
}

function cli(server: ReturnType<typeof journal>, environment: Record<string, string> = {}) {
  const lines: string[] = [];
  const program = createCli({
    io: { write: (line: string) => lines.push(line) },
    serverImport: {
      fetch: server.fetch,
      environment: {
        DRAFT_LOOP_SERVER_TOKEN: "fixture-token",
        WORKPRINT_GRANT_TOKEN: grantToken,
        ...environment,
      },
    },
  });
  program.exitOverride();
  const run = (...args: string[]) =>
    program.parseAsync(["node", "draft-loop", "work-journal", "import-workprint", ...args]);
  return { lines, run };
}

describe("work-journal import-workprint", () => {
  it("files kept units as pending notes and skips ones already in the journal", async () => {
    const workprint = await workprintStub([
      unit("u_fixture_1"),
      unit("u_fixture_2", { outcome: "shipped", proof: [{ type: "pull_request", ref: "#7" }] }),
      unit("u_fixture_3", { review: { state: "candidate" } }),
      { id: "u_fixture_4", schema_version: "workprint-unit-v1" },
    ]);
    const server = journal(["workprint:u_fixture_2"]);
    const { lines, run } = cli(server);
    await run("--workprint-url", workprint.url);

    expect(server.posted).toHaveLength(2);
    expect(server.posted[0]).toMatchObject({
      title: "Fixed flaky booking export in the Fernhill site",
      period: { start: "2026-11-02", end: "2026-11-03" },
      project: { name: "Fernhill bookings", visibility: "unknown" },
      technologies: ["TypeScript", "Cron"],
      category: "other",
      candidate_role: ["directed"],
      outcome: "fixed",
      verified_by: "A test run passed: pnpm test export",
      dedupe_key: "workprint:u_fixture_1",
    });
    expect(String(server.posted[0]?.summary)).toContain(
      "My part: Found the race and chose the lock file.",
    );
    expect(server.posted[1]).not.toHaveProperty("verified_by");
    expect(lines).toEqual([
      "u_fixture_1: filed, waits for your review (wjn_fixture_0002).",
      "u_fixture_2: already in the journal.",
      "Skipped u_fixture_3: it is not kept in Workprint's review.",
      "Skipped u_fixture_4: it does not match Workprint's unit schema (workprint-unit-v1).",
      "1 new note waiting for review; 1 already there or refused, 2 skipped.",
    ]);
    expect(lines.join("\n")).not.toContain(grantToken);

    // A second pull files nothing new.
    lines.length = 0;
    await run("--workprint-url", workprint.url);
    expect(lines.at(-1)).toBe(
      "0 new notes waiting for review; 2 already there or refused, 2 skipped.",
    );
  });

  it("prints the notes and sends nothing on --dry-run", async () => {
    const workprint = await workprintStub([unit("u_fixture_1")]);
    const server = journal();
    const { lines, run } = cli(server, { DRAFT_LOOP_SERVER_TOKEN: "" });
    await run("--workprint-url", workprint.url, "--dry-run");
    expect(server.posted).toEqual([]);
    expect(lines).toEqual([
      "Would file u_fixture_1: Fixed flaky booking export in the Fernhill site (fixed)",
      "Dry run: 1 note to file, nothing sent.",
    ]);
  });

  it("refuses a wrong or revoked grant token with a clear message", async () => {
    const workprint = await workprintStub([unit("u_fixture_1")]);
    const server = journal();
    const { run } = cli(server, { WORKPRINT_GRANT_TOKEN: "wpg_revoked" });
    await expect(run("--workprint-url", workprint.url)).rejects.toThrow(
      "Workprint refused the grant token (401): it is wrong or was revoked.",
    );
    expect(workprint.reads).toBe(0);
    expect(server.posted).toEqual([]);
  });

  it("refuses a Workprint address off this machine before sending the token", async () => {
    const server = journal();
    const { run } = cli(server);
    for (const url of [
      "http://workprint.example.test:7319",
      "http://10.0.0.5:7319",
      "file:///tmp",
    ]) {
      await expect(run("--workprint-url", url)).rejects.toThrow(
        "--workprint-url must be Workprint's read API on this machine",
      );
    }
    expect(server.posted).toEqual([]);
  });

  it("asks for a grant token when none is given", async () => {
    const { run } = cli(journal(), { WORKPRINT_GRANT_TOKEN: "" });
    await expect(run()).rejects.toThrow("No Workprint grant token.");
  });
});
