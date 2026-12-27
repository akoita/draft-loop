import type { ApplicationService } from "@draft-loop/application";
import {
  CareerCertificationsError,
  type CareerCertificationsService,
} from "@draft-loop/application/career-certifications";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";

import { buildApi } from "./app.js";
import { noCareerCertifications } from "./career-certification-routes.js";

const ownerToken = "owner-token-for-tests-0123456789abcdef";
const headers = { authorization: `Bearer ${ownerToken}` };
const url = "/v1/workspaces/workspace-1/career-certifications";
const id = "certification-0123456789abcdef";

let app: FastifyInstance;

async function build(careerCertifications: CareerCertificationsService): Promise<void> {
  app = await buildApi({
    ownerToken,
    application: {
      service: {} as ApplicationService,
      workspaceRoot: (workspaceId) => `/tenants/owner/workspaces/${workspaceId}`,
      enqueueRun: async () => undefined,
      budgetCeiling: { maxRounds: 5, maxCostUsd: 3, maxDurationMs: 1_800_000 },
      monthUsage: async () => [],
      careerCertifications,
    },
  });
}

const upload = (payload: string) =>
  app.inject({
    method: "POST",
    url,
    headers: { ...headers, "content-type": "application/octet-stream" },
    payload: Buffer.from(payload),
  });

afterEach(async () => {
  await app.close();
});

describe("career certification routes (#4229)", () => {
  it("imports a file, lists it and takes one out", async () => {
    let inProfile = false;
    let keep = false;
    await build({
      list: async () => [
        {
          id,
          kind: "certification",
          name: "Harbour Data Engineer",
          origin: "badge",
          importedAt: "2026-05-02T10:00:00.000Z",
          held: "added",
          factIds: ["fact-1"],
          inProfile,
          expired: false,
          keepExpired: keep,
        },
      ],
      importFile: async (_root, bytes) => {
        if (new TextDecoder().decode(bytes) !== "badge") {
          throw new CareerCertificationsError("file_unreadable", "Not a badge file.");
        }
        inProfile = true;
        return { added: 1, completed: 0, unchanged: 0, skipped: 0 };
      },
      include: async (_root, wanted, included) => {
        if (wanted !== id) {
          throw new CareerCertificationsError("certification_not_found", "No such certification.");
        }
        inProfile = included;
      },
      keepExpired: async (_root, _wanted, wantedKeep) => {
        keep = wantedKeep;
      },
    });
    const imported = await upload("badge");
    expect(imported.statusCode).toBe(200);
    expect(imported.json()).toMatchObject({
      imported: { added: 1 },
      certifications: [{ id, inProfile: true, disagrees: false, keepExpired: false }],
    });
    expect(imported.body).not.toContain("fact-1");
    const refused = await upload("other");
    expect(refused.statusCode).toBe(422);
    expect(refused.json().error.code).toBe("file_unreadable");
    const put = (payload: object) => app.inject({ method: "PUT", url, headers, payload });
    expect((await put({ id, included: false })).json()).toMatchObject({
      certifications: [{ inProfile: false }],
    });
    expect((await put({ id, keepExpired: true })).json()).toMatchObject({
      certifications: [{ inProfile: false, keepExpired: true }],
    });
    expect((await put({ id, included: true, keepExpired: true })).statusCode).toBe(400);
    expect((await put({ id: id.replace("0", "1"), included: false })).statusCode).toBe(404);
    expect((await put({ id: "../x", included: false })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url, headers })).statusCode).toBe(200);
  });

  it("answers that the feature is off", async () => {
    await build(noCareerCertifications);
    for (const response of [await app.inject({ method: "GET", url, headers }), await upload("x")]) {
      expect(response.statusCode).toBe(404);
      expect(response.json().error.code).toBe("certifications_off");
    }
  });
});
