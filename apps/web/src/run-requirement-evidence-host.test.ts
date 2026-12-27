import { ApiRequestError } from "@draft-loop/client-core/api-client";
import { describe, expect, it } from "vitest";

import { hostOver } from "./host-test-support.js";
import { createRunRequirementEvidence } from "./run-requirement-evidence-host.js";

const route = "GET /v1/workspaces/{workspaceId}/runs/{runId}/requirement-evidence";
const map = {
  runId: "run-1",
  mode: "semantic",
  modelId: "embed-small",
  chunkCount: 12,
  grading: "graded",
  requirements: [
    {
      requirementId: "req-1",
      text: "Builds data pipelines",
      candidates: [
        {
          chunkId: "chunk-1",
          origin: "both",
          score: 0.71,
          source: "cv.md",
          lineStart: 3,
          lineEnd: 7,
          grade: "supports",
        },
      ],
    },
  ],
};

describe("run requirement evidence over HTTP", () => {
  it("reads a run's map", async () => {
    const { client, call, calls } = hostOver({ [route]: () => map });
    const evidence = createRunRequirementEvidence(client, call);
    expect(await evidence.getRunRequirementEvidence("owner", "run-1")).toEqual(map);
    expect(calls[0]?.input).toEqual({ path: { workspaceId: "owner", runId: "run-1" } });
  });

  it("answers no map for a run that recorded none", async () => {
    const { client, call } = hostOver({
      [route]: () => {
        throw new ApiRequestError(404, "not_found", "No map.");
      },
    });
    const evidence = createRunRequirementEvidence(client, call);
    expect(await evidence.getRunRequirementEvidence("owner", "run-1")).toBeNull();
  });
});
