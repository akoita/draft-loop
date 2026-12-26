import type { ApplicationService } from "@draft-loop/application";
import type { ReviewShareStore, StoredReviewShare } from "@draft-loop/storage-postgres";
import Fastify, { type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import { afterEach, describe, expect, it } from "vitest";

import { sendError } from "./errors.js";
import { registerReviewShareRoutes } from "./review-share-routes.js";

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

const token = "t".repeat(43);
const path = "/v1/workspaces/record-a/runs/run-1/share";
const off = { contactDetails: false, evidenceQuotes: false, decisions: false };

const draft = {
  id: "artifact-1",
  version: 3,
  createdAt: "2026-12-20T10:00:00.000Z",
  sections: [
    {
      id: "header",
      title: "Header",
      kind: "header",
      blocks: [
        {
          id: "b1",
          type: "paragraph",
          text: "Camille Moreau | camille@example.test",
          edited: false,
          claimIds: [],
        },
      ],
    },
  ],
  claims: [],
};

/** One share in memory, which every tenant can open by its token when it is in the audience. */
function memoryShares() {
  let share: StoredReviewShare | undefined;
  const calls: { readonly tenantId: string; readonly input: unknown }[] = [];
  const storeFor = (tenantId: string): ReviewShareStore => ({
    find: async () => share,
    publish: async (input) => {
      calls.push({ tenantId, input });
      share = {
        token,
        audience: input.audience,
        emails: input.emails,
        copy: input.copy,
        copiedAt: "2026-12-26T12:00:00.000Z",
        expiresAt: "2027-01-25T12:00:00.000Z",
      };
      return share;
    },
    change: async ({ audience, emails }) => {
      if (share === undefined) return undefined;
      share = { ...share, ...(audience && { audience }), ...(emails && { emails }) };
      return share;
    },
    stop: async () => {
      const had = share !== undefined;
      share = undefined;
      return had;
    },
    open: async (reader) => {
      calls.push({ tenantId, input: reader });
      if (share === undefined || reader.token !== share.token) return undefined;
      const named = reader.email !== undefined && share.emails.includes(reader.email);
      return share.audience === "all" || named ? share : undefined;
    },
  });
  return { storeFor, calls };
}

async function shareServer(options: { readonly draft?: typeof draft | null } = {}) {
  const shares = memoryShares();
  const server = Fastify();
  server.setValidatorCompiler(validatorCompiler);
  server.setSerializerCompiler(serializerCompiler);
  server.setErrorHandler(sendError);
  server.decorateRequest("caller", undefined);
  server.decorateRequest("signInIdentity", undefined);
  server.decorateRequest("agentToken", undefined);
  server.addHook("onRequest", async (request) => {
    const who = request.headers["x-test-as"];
    if (who === "owner-token") request.caller = { kind: "owner" };
    if (who !== "owner" && who !== "reader" && who !== "unverified" && who !== "agent") return;
    const email = who === "owner" ? "camille@example.test" : "reader@example.test";
    request.caller = {
      kind: "member",
      tenantId: who === "owner" ? "org-a" : "org-b",
      memberId: `member-${who}`,
      role: "owner",
    };
    if (who === "agent") {
      request.agentToken = { id: "agent", workspaceId: "record-a", scopes: [] };
    }
    request.signInIdentity = {
      issuer: "https://id.example.test",
      subject: who,
      email,
      emailVerified: who !== "unverified",
    };
  });
  registerReviewShareRoutes(server, {
    service: {
      readRunReview: async ({ runId }: { readonly runId: string }) =>
        runId === "run-1"
          ? { draft: options.draft === undefined ? draft : options.draft, findings: [] }
          : undefined,
      listApplications: async () => [
        { name: "Northwind - Billing Engineer", runs: [{ id: "run-1" }] },
      ],
    } as unknown as ApplicationService,
    workspaceRoot: (workspaceId) => `root/${workspaceId}`,
    reviewSharesFor: shares.storeFor,
  });
  app = server;
  const send = (
    as: string,
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    url: string,
    payload?: object,
  ) =>
    server.inject({
      method,
      url,
      headers: { "x-test-as": as },
      ...(payload === undefined ? {} : { payload }),
    });
  const share = (body: object = {}) =>
    send("owner", "PUT", path, {
      version: 3,
      audience: "selected",
      emails: ["Reader@Example.test ", "reader@example.test"],
      options: off,
      days: 30,
      ...body,
    });
  const open = (as: string, link = token) =>
    send(as, "POST", "/v1/shared-reviews/open", { token: link });
  return { send, share, open, calls: shares.calls };
}

describe("sharing a review", () => {
  it("previews the exact copy it then stores, without the contact details", async () => {
    const { send, share, calls } = await shareServer();

    const preview = await send("owner", "POST", `${path}/preview`, { options: off });
    const shared = await share();

    expect(preview.statusCode).toBe(200);
    expect(shared.statusCode).toBe(200);
    expect(preview.body).not.toContain("camille@example.test");
    const [published] = calls;
    expect(published).toMatchObject({
      tenantId: "org-a",
      input: { sharedBy: "member-owner", emails: ["reader@example.test"], days: 30 },
    });
    expect(published?.input).toMatchObject({ copy: preview.json() });
    const state = await send("owner", "GET", path);
    expect(state.json()).toEqual({ share: shared.json(), currentVersion: 3 });
  });

  it("refuses a version the person did not preview, no draft, and naming nobody", async () => {
    const { share } = await shareServer();
    const stale = await share({ version: 2 });
    const nobody = await share({ emails: [] });
    const forever = await share({ days: 365 });
    await app?.close();
    const { share: shareNothing } = await shareServer({ draft: null });
    const undrafted = await shareNothing();

    expect([stale.statusCode, stale.json().error.code]).toEqual([409, "review_version_changed"]);
    expect([nobody.statusCode, nobody.json().error.code]).toEqual([400, "no_reader_named"]);
    expect(forever.statusCode).toBe(400);
    expect([undrafted.statusCode, undrafted.json().error.code]).toEqual([409, "no_draft"]);
  });

  it("changes the readers, never leaving a link nobody can open", async () => {
    const { send, share } = await shareServer();
    expect((await send("owner", "PATCH", path, { audience: "all" })).statusCode).toBe(404);
    await share();

    const emptied = await send("owner", "PATCH", path, { emails: [] });
    const widened = await send("owner", "PATCH", path, { audience: "all", emails: [] });
    const narrowed = await send("owner", "PATCH", path, { audience: "selected" });

    expect(emptied.statusCode).toBe(400);
    expect(widened.json()).toMatchObject({ audience: "all", emails: [], version: 3 });
    expect(narrowed.statusCode).toBe(400);
  });
});

describe("opening a shared review", () => {
  it("answers the copy and its dates alone", async () => {
    const { share, open, calls } = await shareServer();
    await share();

    const opened = await open("reader");

    expect(opened.statusCode).toBe(200);
    expect(opened.headers["cache-control"]).toBe("no-store");
    expect(Object.keys(opened.json()).sort()).toEqual(["copiedAt", "expiresAt", "review"]);
    expect(opened.body).not.toContain(token);
    expect(opened.body).not.toContain("reader@example.test");
    // The reader's own organisation opens it, with the email they proved.
    expect(calls.at(-1)).toEqual({
      tenantId: "org-b",
      input: { token, memberId: "member-reader", email: "reader@example.test" },
    });
  });

  it("answers the same refusal to every link and reader it does not serve", async () => {
    const { send, share, open } = await shareServer();
    await share();

    const refusals = [
      await open("unverified"),
      await open("reader", "x".repeat(43)),
      await open("reader", "not a link"),
      await open("agent"),
      await open("owner-token"),
      await open("nobody"),
    ];
    expect((await send("owner", "DELETE", path)).statusCode).toBe(204);
    refusals.push(await open("reader"));

    for (const refusal of refusals) {
      expect(refusal.statusCode).toBe(404);
      expect(refusal.json()).toEqual(refusals[0]?.json());
    }
    expect(refusals[0]?.json().error.code).toBe("shared_review_unavailable");
  });

  it("lets no agent and no owner token share a review", async () => {
    const { send } = await shareServer();
    for (const as of ["agent", "owner-token", "nobody"]) {
      expect((await send(as, "GET", path)).statusCode).toBe(404);
      expect((await send(as, "DELETE", path)).statusCode).toBe(404);
    }
  });
});
