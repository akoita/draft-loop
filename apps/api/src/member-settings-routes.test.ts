import {
  defaultMemberDisplayPreference,
  type MemberDisplayPreference,
  type MemberScreenLanguage,
  type MemberSettingsStore,
} from "@draft-loop/storage/member-settings";
import { TenantDirectoryError } from "@draft-loop/storage/tenant-directory";
import type { FastifyInstance } from "fastify";
import { createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey, SignJWT } from "jose";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { buildApi } from "./app.js";

const ownerToken = "owner-token-for-tests-0123456789abcdef";
const issuer = "https://id.example.test/realms/draft-loop";
const audience = "draft-loop-api";
const members = ["member-north", "member-other"];

/** Each fictional member's unsubscribe secret. */
function unsubscribeSecret(memberId: string): string {
  return `${memberId === "member-north" ? "a" : "b"}`.repeat(64);
}

/** Saved languages by organisation and member; only the listed members exist. */
function memorySettings(): MemberSettingsStore & {
  saved: Map<string, MemberScreenLanguage>;
  displays: Map<string, MemberDisplayPreference>;
  approvalEmails: Map<string, boolean>;
} {
  const saved = new Map<string, MemberScreenLanguage>();
  const displays = new Map<string, MemberDisplayPreference>();
  const approvalEmails = new Map<string, boolean>();
  return {
    saved,
    displays,
    approvalEmails,
    readApprovalEmail: async ({ organisationId, memberId }) =>
      approvalEmails.get(`${organisationId}/${memberId}`) ?? false,
    readApprovalEmailUnsubscribe: async ({ organisationId, memberId }) =>
      approvalEmails.get(`${organisationId}/${memberId}`) === true
        ? unsubscribeSecret(memberId)
        : undefined,
    unsubscribeApprovalEmail: async ({ organisationId, memberId, secret }) => {
      const key = `${organisationId}/${memberId}`;
      if (!members.includes(memberId) || secret !== unsubscribeSecret(memberId)) return false;
      approvalEmails.set(key, false);
      return true;
    },
    saveApprovalEmail: async ({ organisationId, memberId, enabled }) => {
      if (!members.includes(memberId)) {
        throw new TenantDirectoryError("member_not_found", "No such member.");
      }
      approvalEmails.set(`${organisationId}/${memberId}`, enabled);
    },
    readDisplayPreference: async ({ organisationId, memberId }) =>
      displays.get(`${organisationId}/${memberId}`) ?? defaultMemberDisplayPreference,
    saveDisplayPreference: async ({ organisationId, memberId, preference }) => {
      if (!members.includes(memberId)) {
        throw new TenantDirectoryError("member_not_found", "No such member.");
      }
      displays.set(`${organisationId}/${memberId}`, preference);
    },
    readScreenLanguage: async ({ organisationId, memberId }) =>
      saved.get(`${organisationId}/${memberId}`),
    saveScreenLanguage: async ({ organisationId, memberId, language }) => {
      if (!members.includes(memberId)) {
        throw new TenantDirectoryError("member_not_found", "No such member.");
      }
      saved.set(`${organisationId}/${memberId}`, language);
    },
  };
}

let signingKey: Awaited<ReturnType<typeof generateKeyPair>>;
let keys: JWTVerifyGetKey;
let app: FastifyInstance | undefined;

beforeAll(async () => {
  signingKey = await generateKeyPair("ES256");
  keys = createLocalJWKSet({
    keys: [{ ...(await exportJWK(signingKey.publicKey)), kid: "key-1", alg: "ES256" }],
  });
});

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function signIn(memberId: string): Promise<string> {
  const token = await new SignJWT({ email_verified: true })
    .setProtectedHeader({ alg: "ES256", kid: "key-1" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject(memberId)
    .setExpirationTime("5m")
    .sign(signingKey.privateKey);
  return `Bearer ${token}`;
}

async function api(settings: MemberSettingsStore, mode: "owner" | "oidc" = "oidc") {
  app = await buildApi({
    ownerToken,
    memberSettings: settings,
    auth:
      mode === "owner"
        ? { mode: "owner" }
        : {
            mode: "oidc",
            issuer,
            audience,
            webClientId: "draft-loop-web",
            allowHttp: false,
            keys,
            resolveSignIn: async ({ subject }) => ({
              tenantId: "org-north",
              memberId: subject,
              role: "member" as const,
            }),
          },
  });
  return app;
}

describe("/v1/me/screen-language", () => {
  it("answers null until the member saves a language, then the saved one", async () => {
    const settings = memorySettings();
    const server = await api(settings);
    const authorization = await signIn("member-north");

    const before = await server.inject({
      method: "GET",
      url: "/v1/me/screen-language",
      headers: { authorization },
    });
    expect(before.statusCode).toBe(200);
    expect(before.json()).toEqual({ language: null });

    const saved = await server.inject({
      method: "PUT",
      url: "/v1/me/screen-language",
      headers: { authorization },
      payload: { language: "fr" },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toEqual({ language: "fr" });
    expect(settings.saved.get("org-north/member-north")).toBe("fr");

    const after = await server.inject({
      method: "GET",
      url: "/v1/me/screen-language",
      headers: { authorization },
    });
    expect(after.json()).toEqual({ language: "fr" });
  });

  it("refuses a language the screens do not offer, and a member the directory lost", async () => {
    const server = await api(memorySettings());
    const unsupported = await server.inject({
      method: "PUT",
      url: "/v1/me/screen-language",
      headers: { authorization: await signIn("member-north") },
      payload: { language: "de" },
    });
    expect(unsupported.statusCode).toBe(400);

    const gone = await server.inject({
      method: "PUT",
      url: "/v1/me/screen-language",
      headers: { authorization: await signIn("member-gone") },
      payload: { language: "fr" },
    });
    expect(gone.statusCode).toBe(404);
  });

  it("answers 404 to the owner token, whose screen keeps the browser's choice", async () => {
    const server = await api(memorySettings(), "owner");
    const response = await server.inject({
      method: "GET",
      url: "/v1/me/screen-language",
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: "not_found" } });
  });
});

describe("/v1/me/display-preference", () => {
  it("answers the default until the member saves one, then the saved one", async () => {
    const settings = memorySettings();
    const server = await api(settings);
    const authorization = await signIn("member-north");

    const before = await server.inject({
      method: "GET",
      url: "/v1/me/display-preference",
      headers: { authorization },
    });
    expect(before.statusCode).toBe(200);
    expect(before.json()).toEqual({ mode: null, guideHidden: false });

    const saved = await server.inject({
      method: "PUT",
      url: "/v1/me/display-preference",
      headers: { authorization },
      payload: { mode: "everything", guideHidden: true },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toEqual({ mode: "everything", guideHidden: true });

    const after = await server.inject({
      method: "GET",
      url: "/v1/me/display-preference",
      headers: { authorization },
    });
    expect(after.json()).toEqual({ mode: "everything", guideHidden: true });
  });

  it("refuses an unknown mode, extra fields and a member the directory lost", async () => {
    const server = await api(memorySettings());
    const authorization = await signIn("member-north");
    for (const payload of [
      { mode: "expert", guideHidden: false },
      { mode: "guided", guideHidden: false, extra: 1 },
      { mode: "guided" },
    ]) {
      const refused = await server.inject({
        method: "PUT",
        url: "/v1/me/display-preference",
        headers: { authorization },
        payload,
      });
      expect(refused.statusCode).toBe(400);
    }
    const gone = await server.inject({
      method: "PUT",
      url: "/v1/me/display-preference",
      headers: { authorization: await signIn("member-gone") },
      payload: { mode: "guided", guideHidden: false },
    });
    expect(gone.statusCode).toBe(404);
  });

  it("answers 404 to the owner token, whose screen keeps the browser's choice", async () => {
    const server = await api(memorySettings(), "owner");
    const response = await server.inject({
      method: "GET",
      url: "/v1/me/display-preference",
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(response.statusCode).toBe(404);
  });
});

describe("/v1/me/approval-email", () => {
  it("is off until the member turns it on, and turns off again", async () => {
    const settings = memorySettings();
    const server = await api(settings);
    const authorization = await signIn("member-north");

    const before = await server.inject({
      method: "GET",
      url: "/v1/me/approval-email",
      headers: { authorization },
    });
    expect(before.statusCode).toBe(200);
    expect(before.json()).toEqual({ enabled: false });

    for (const enabled of [true, false]) {
      const saved = await server.inject({
        method: "PUT",
        url: "/v1/me/approval-email",
        headers: { authorization },
        payload: { enabled },
      });
      expect(saved.statusCode).toBe(200);
      expect(saved.json()).toEqual({ enabled });
      expect(settings.approvalEmails.get("org-north/member-north")).toBe(enabled);
    }
  });

  it("refuses a body that is not a switch, a lost member and the owner token", async () => {
    const server = await api(memorySettings());
    const malformed = await server.inject({
      method: "PUT",
      url: "/v1/me/approval-email",
      headers: { authorization: await signIn("member-north") },
      payload: { enabled: "yes" },
    });
    expect(malformed.statusCode).toBe(400);
    const gone = await server.inject({
      method: "PUT",
      url: "/v1/me/approval-email",
      headers: { authorization: await signIn("member-gone") },
      payload: { enabled: true },
    });
    expect(gone.statusCode).toBe(404);
    await server.close();
    app = undefined;

    const owner = await api(memorySettings(), "owner");
    const response = await owner.inject({
      method: "GET",
      url: "/v1/me/approval-email",
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(response.statusCode).toBe(404);
  });
});

describe("/v1/approval-email/unsubscribe (#3430)", () => {
  const link = (secret: string, member = "member-north") =>
    `/v1/approval-email/unsubscribe?organisation=org-north&member=${member}&secret=${secret}`;

  it("shows a button without a sign-in and changes nothing when opened", async () => {
    const settings = memorySettings();
    settings.approvalEmails.set("org-north/member-north", true);
    const server = await api(settings);

    const opened = await server.inject({ method: "GET", url: link("a".repeat(64)) });
    expect(opened.statusCode).toBe(200);
    expect(opened.headers["content-type"]).toContain("text/html");
    expect(opened.body).toContain('<form method="post"');
    expect(opened.body).toContain("Stop these emails");
    expect(settings.approvalEmails.get("org-north/member-north")).toBe(true);

    const french = await server.inject({
      method: "GET",
      url: link("a".repeat(64)),
      headers: { "accept-language": "fr-FR,fr;q=0.9" },
    });
    expect(french.body).toContain("Arrêter ces e-mails");
  });

  it("turns the email off on a one-click post, also a second time", async () => {
    const settings = memorySettings();
    settings.approvalEmails.set("org-north/member-north", true);
    const server = await api(settings);

    const oneClick = await server.inject({
      method: "POST",
      url: link("a".repeat(64)),
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: "List-Unsubscribe=One-Click",
    });
    expect(oneClick.statusCode).toBe(200);
    expect(oneClick.body).toContain("Approval emails stopped");
    expect(settings.approvalEmails.get("org-north/member-north")).toBe(false);

    const again = await server.inject({ method: "POST", url: link("a".repeat(64)) });
    expect(again.statusCode).toBe(200);
  });

  it("refuses a tampered link and one that is not a link", async () => {
    const settings = memorySettings();
    settings.approvalEmails.set("org-north/member-north", true);
    settings.approvalEmails.set("org-north/member-other", true);
    const server = await api(settings);

    // Another member's secret does not stop this member's email.
    const tampered = await server.inject({ method: "POST", url: link("b".repeat(64)) });
    expect(tampered.statusCode).toBe(404);
    expect(settings.approvalEmails.get("org-north/member-north")).toBe(true);

    const malformed = await server.inject({ method: "POST", url: link("not-hex") });
    expect(malformed.statusCode).toBe(400);
    const markup = await server.inject({
      method: "GET",
      url: link("a".repeat(64), "<script>"),
    });
    expect(markup.statusCode).toBe(400);
    expect(settings.approvalEmails.get("org-north/member-other")).toBe(true);
  });
});
