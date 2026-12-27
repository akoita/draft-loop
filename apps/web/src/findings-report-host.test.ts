import { describe, expect, it } from "vitest";

import { createFindingsReport } from "./findings-report-host.js";
import { hostOver } from "./host-test-support.js";

const path = { workspaceId: "owner", runId: "run-1" };
const reportRoute = "GET /v1/workspaces/{workspaceId}/runs/{runId}/findings-report";
const analysisRoute = "GET /v1/workspaces/{workspaceId}/runs/{runId}/analysis";

function reportOver(answers: Readonly<Record<string, unknown>>) {
  const { client, call, download, ...seen } = hostOver(
    Object.fromEntries(Object.entries(answers).map(([route, answer]) => [route, () => answer])),
  );
  return { report: createFindingsReport(client, call, download), ...seen };
}

describe("findings report over HTTP", () => {
  it("fetches the report in the chosen format and saves it as a file", async () => {
    const { report, calls, downloads } = reportOver({
      [reportRoute]: new Blob(["# Findings report"], { type: "text/markdown" }),
    });
    await report.download("owner", "run-1", "markdown");
    expect(calls).toEqual([
      { operation: reportRoute, input: { path, query: { format: "markdown" } } },
    ]);
    expect(downloads).toEqual([{ name: "findings-run-1.md", type: "text/markdown" }]);
  });

  it("saves a JSON report the client already parsed as a JSON file", async () => {
    const { report, downloads } = reportOver({ [reportRoute]: { version: 1, runId: "run-1" } });
    await report.download("owner", "run-1", "json");
    expect(downloads).toEqual([{ name: "findings-run-1.json", type: "application/json" }]);
  });

  it("downloads the run for analysis as a zip", async () => {
    const { report, downloads } = reportOver({
      [analysisRoute]: new Blob(["PK"], { type: "application/zip" }),
    });
    await report.download("owner", "run-1", "zip");
    expect(downloads).toEqual([{ name: "analysis-run-1.zip", type: "application/zip" }]);
  });

  it("reads what the simple path took out from the JSON report (#3620)", async () => {
    const message = "Led 40 engineers has no source";
    const { report, calls } = reportOver({
      [reportRoute]: {
        version: 1,
        rounds: [{ number: 1 }, { number: 2 }],
        findings: [{ round: 1, code: "unsupported-claim", message, decision: "pending" }],
      },
    });
    expect(await report.takenOut?.("owner", "run-1")).toEqual({
      runId: "run-1",
      claims: [{ round: 1, message }],
    });
    expect(calls[0]?.input).toEqual({ path, query: { format: "json" } });
  });
});
