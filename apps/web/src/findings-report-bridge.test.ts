import type { ApiClient } from "@draft-loop/client-core/api-client";
import { createCapabilityPort } from "@draft-loop/ui/bridge";
import { describe, expect, it } from "vitest";
import { createHttpBridge } from "./http-bridge.js";

describe("findings report over HTTP", () => {
  it("fetches the report in the chosen format and saves it as a file", async () => {
    const calls: { operation: string; input: unknown }[] = [];
    const saved: { name: string; type: string }[] = [];
    const client: ApiClient = {
      call: async (operation, input) => {
        calls.push({ operation, input });
        return new Blob(["# Findings report"], { type: "text/markdown" }) as never;
      },
    };
    const port = createCapabilityPort(
      createHttpBridge({
        client,
        download: (bytes, name) => saved.push({ name, type: bytes.type }),
      }),
    );
    expect(port.hasCapability("run.findings-report")).toBe(true);
    const result = await port.execute({
      type: "run.findings-report",
      input: { workspaceId: "owner", runId: "run-1", format: "markdown" },
    });
    expect(calls).toEqual([
      {
        operation: "GET /v1/workspaces/{workspaceId}/runs/{runId}/findings-report",
        input: { path: { workspaceId: "owner", runId: "run-1" }, query: { format: "markdown" } },
      },
    ]);
    expect(saved).toEqual([{ name: "findings-run-1.md", type: "text/markdown" }]);
    expect(result).toEqual({ ok: true, value: { runId: "run-1", format: "markdown" } });
  });

  it("saves a JSON report the client already parsed as a JSON file", async () => {
    const saved: { name: string; type: string }[] = [];
    const client: ApiClient = { call: async () => ({ version: 1, runId: "run-1" }) as never };
    const port = createCapabilityPort(
      createHttpBridge({
        client,
        download: (bytes, name) => saved.push({ name, type: bytes.type }),
      }),
    );
    await port.execute({
      type: "run.findings-report",
      input: { workspaceId: "owner", runId: "run-1", format: "json" },
    });
    expect(saved).toEqual([{ name: "findings-run-1.json", type: "application/json" }]);
  });

  it("refuses a format the contract does not name", async () => {
    const port = createCapabilityPort(
      createHttpBridge({ client: { call: async () => ({}) as never } }),
    );
    const result = await port.execute({
      type: "run.findings-report",
      input: { workspaceId: "owner", runId: "run-1", format: "pdf" as never },
    });
    expect(result.ok).toBe(false);
  });
});

describe("run for analysis over HTTP", () => {
  it("downloads the zip from the analysis route", async () => {
    const calls: string[] = [];
    const saved: string[] = [];
    const client: ApiClient = {
      call: async (operation) => {
        calls.push(operation);
        return new Blob(["PK"], { type: "application/zip" }) as never;
      },
    };
    const port = createCapabilityPort(
      createHttpBridge({ client, download: (_bytes, name) => saved.push(name) }),
    );
    await port.execute({
      type: "run.findings-report",
      input: { workspaceId: "owner", runId: "run-1", format: "zip" },
    });
    expect(calls).toEqual(["GET /v1/workspaces/{workspaceId}/runs/{runId}/analysis"]);
    expect(saved).toEqual(["analysis-run-1.zip"]);
  });

  it("reads what the simple path took out from the JSON report (#3620)", async () => {
    const calls: { operation: string; input: unknown }[] = [];
    const client: ApiClient = {
      call: async (operation, input) => {
        calls.push({ operation, input });
        return {
          version: 1,
          rounds: [{ number: 1 }, { number: 2 }],
          findings: [
            {
              round: 1,
              code: "unsupported-claim",
              message: "Led 40 engineers has no source",
              decision: "pending",
            },
          ],
        } as never;
      },
    };
    const port = createCapabilityPort(createHttpBridge({ client }));
    expect(port.hasCapability("run.taken-out")).toBe(true);
    const result = await port.execute({
      type: "run.taken-out",
      input: { workspaceId: "owner", runId: "run-1" },
    });
    expect(calls).toEqual([
      {
        operation: "GET /v1/workspaces/{workspaceId}/runs/{runId}/findings-report",
        input: { path: { workspaceId: "owner", runId: "run-1" }, query: { format: "json" } },
      },
    ]);
    expect(result).toEqual({
      ok: true,
      value: { runId: "run-1", claims: [{ round: 1, message: "Led 40 engineers has no source" }] },
    });
  });
});
