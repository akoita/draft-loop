import { describe, expect, it } from "vitest";

import { approvalWaitEmail, reachedApproval, sendApprovalEmails } from "./approval-email.js";
import type { MailMessage } from "./mail.js";

describe("the approval email", () => {
  it("goes out only on the job that moves the run to approval", () => {
    expect(reachedApproval({ state: "awaiting-approval" }, { state: "reviewing" })).toBe(true);
    expect(reachedApproval({ state: "awaiting-approval" }, undefined)).toBe(true);
    expect(reachedApproval({ state: "awaiting-approval" }, { state: "awaiting-approval" })).toBe(
      false,
    );
    expect(reachedApproval({ state: "reviewing" }, { state: "drafting" })).toBe(false);
    expect(reachedApproval(undefined, { state: "drafting" })).toBe(false);
  });

  it("carries the round and the service's links only, in English and French", () => {
    for (const locale of ["en", "fr"] as const) {
      const message = approvalWaitEmail({
        locale,
        round: 2,
        runId: "run-1",
        serviceUrl: "https://app.example.test/",
      });
      expect(message.text).toContain("2");
      expect(message.text.match(/https?:\/\/\S+/gu)).toEqual([
        "https://app.example.test/#review=run-1",
        "https://app.example.test/#coding-agents",
      ]);
    }
  });

  it("links to a one-click unsubscribe and names it in the List-Unsubscribe headers", async () => {
    const sent: MailMessage[] = [];
    const secret = "c".repeat(64);
    await sendApprovalEmails(
      {
        recipients: async () => [
          {
            email: "a@north.example.test",
            locale: "en",
            unsubscribe: { organisationId: "org-north", memberId: "member-a", secret },
          },
        ],
        send: async (_template, message) => {
          sent.push(message);
          return true;
        },
        serviceUrl: "https://app.example.test/",
      },
      { tenantId: "org-north", runId: "run-1" },
      { round: 1 },
    );
    const link = `https://app.example.test/v1/approval-email/unsubscribe?organisation=org-north&member=member-a&secret=${secret}`;
    expect(sent[0]?.text).toContain(`To stop them: ${link}`);
    expect(sent[0]?.text).not.toContain("#coding-agents");
    expect(sent[0]?.headers).toEqual({
      "List-Unsubscribe": `<${link}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
  });

  it("emails each member who asked, in their language, and counts what went out", async () => {
    const sent: MailMessage[] = [];
    const count = await sendApprovalEmails(
      {
        recipients: async (tenantId) => {
          expect(tenantId).toBe("org-north");
          return [
            { email: "a@north.example.test", locale: "en" },
            { email: "b@north.example.test", locale: "fr" },
            { email: "refused@north.example.test", locale: "en" },
          ];
        },
        send: async (template, message) => {
          expect(template).toBe("run_awaiting_approval");
          if (message.to.startsWith("refused")) return false;
          sent.push(message);
          return true;
        },
        serviceUrl: "https://app.example.test",
      },
      { tenantId: "org-north", runId: "run-1" },
      { round: 1 },
    );
    expect(count).toBe(2);
    expect(sent.map((message) => message.subject)).toEqual([
      "A CV is waiting for your approval in Redakloop",
      "Un CV attend votre validation sur Redakloop",
    ]);
    expect(sent.map((message) => message.lang)).toEqual(["en", "fr"]);
  });

  it("sends nothing when nobody asked", async () => {
    let calls = 0;
    const count = await sendApprovalEmails(
      {
        recipients: async () => [],
        send: async () => {
          calls += 1;
          return true;
        },
        serviceUrl: "https://app.example.test",
      },
      { tenantId: "org-north", runId: "run-1" },
      { round: 1 },
    );
    expect([count, calls]).toEqual([0, 0]);
  });
});
