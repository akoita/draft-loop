import type { MemberSettingsStore } from "@draft-loop/storage/member-settings";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

/** The public route an approval email's unsubscribe link and `List-Unsubscribe` header name. */
export const approvalEmailUnsubscribePath = "/v1/approval-email/unsubscribe";

const idPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,191}$/u;

const linkQuery = z.strictObject({
  organisation: z.string().regex(idPattern).describe("The member's organisation id."),
  member: z.string().regex(idPattern).describe("The member id."),
  secret: z
    .string()
    .regex(/^[0-9a-f]{32,128}$/u)
    .describe("The secret from the member's link."),
});

type Language = "en" | "fr";

const pages = {
  en: {
    confirmTitle: "Stop approval emails",
    confirm: "Stop the emails Redakloop sends when a CV waits for your approval?",
    button: "Stop these emails",
    doneTitle: "Approval emails stopped",
    done: "You will no longer get an email when a CV waits for your approval. You can turn it back on in Settings, under Agents.",
    unknownTitle: "Link not recognised",
    unknown:
      "This link does not match an account. Turn the email off in Redakloop's Settings, under Agents.",
  },
  fr: {
    confirmTitle: "Arrêter les e-mails de validation",
    confirm: "Arrêter les e-mails que Redakloop envoie quand un CV attend votre validation ?",
    button: "Arrêter ces e-mails",
    doneTitle: "E-mails de validation arrêtés",
    done: "Vous ne recevrez plus d'e-mail quand un CV attend votre validation. Vous pouvez les réactiver dans les Paramètres, rubrique Agents.",
    unknownTitle: "Lien non reconnu",
    unknown:
      "Ce lien ne correspond à aucun compte. Désactivez l'e-mail dans les Paramètres de Redakloop, rubrique Agents.",
  },
} as const;

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function languageOf(header: string | undefined): Language {
  return header?.trim().toLowerCase().startsWith("fr") === true ? "fr" : "en";
}

function page(
  reply: FastifyReply,
  status: number,
  language: Language,
  title: string,
  body: string,
): FastifyReply {
  const html = `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)} · Redakloop</title></head><body><main><h1>${escapeHtml(title)}</h1>${body}</main></body></html>`;
  return reply
    .code(status)
    .header("content-type", "text/html; charset=utf-8")
    .header("cache-control", "no-store")
    .header("referrer-policy", "no-referrer")
    .send(html);
}

/**
 * One-click unsubscribe from the approval email (#3430), without a sign-in. The link carries the
 * organisation, the member and the secret kept on their settings row, which only turns this email
 * off. Opening it shows a button, so a mail scanner that follows links changes nothing; the button
 * and a mail client's one-click `POST` (RFC 8058) turn the email off.
 */
export function registerApprovalEmailUnsubscribeRoutes(
  parent: FastifyInstance,
  memberSettings: MemberSettingsStore,
): void {
  void parent.register(async (scope) => {
    // RFC 8058 clients post `List-Unsubscribe=One-Click` as a form; the link is the proof.
    scope.addContentTypeParser(
      "application/x-www-form-urlencoded",
      { parseAs: "string", bodyLimit: 1024 },
      (_request, body, done) => done(null, body),
    );
    const app = scope.withTypeProvider<ZodTypeProvider>();

    app.get(
      approvalEmailUnsubscribePath,
      {
        schema: {
          summary: "Show the approval email's unsubscribe page",
          description:
            "Public, from the approval email's link. Answers an HTML page with one button that posts to the same address; opening it changes nothing. 400 for a link that is not one.",
          querystring: linkQuery,
        },
      },
      async (request, reply) => {
        const language = languageOf(request.headers["accept-language"]);
        const text = pages[language];
        const action = `${approvalEmailUnsubscribePath}?${new URLSearchParams(request.query).toString()}`;
        return page(
          reply,
          200,
          language,
          text.confirmTitle,
          `<p>${escapeHtml(text.confirm)}</p><form method="post" action="${escapeHtml(action)}"><input type="hidden" name="List-Unsubscribe" value="One-Click"><button type="submit">${escapeHtml(text.button)}</button></form>`,
        );
      },
    );

    app.post(
      approvalEmailUnsubscribePath,
      {
        schema: {
          summary: "Turn the approval email off from its unsubscribe link",
          description:
            "Public: the page's button and a mail client's one-click unsubscribe (RFC 8058) post here. Turns the member's approval email off when the secret is theirs, also when it was already off, and answers 200 with a short HTML page. 404 for a link that matches no member, 400 for one that is not a link.",
          querystring: linkQuery,
        },
      },
      async (request, reply) => {
        const language = languageOf(request.headers["accept-language"]);
        const text = pages[language];
        const { organisation, member, secret } = request.query;
        const stopped = await memberSettings
          .unsubscribeApprovalEmail({ organisationId: organisation, memberId: member, secret })
          .catch(() => false);
        request.log.info(
          { event: "approval_email_unsubscribe", stopped },
          "approval email unsubscribe",
        );
        return stopped
          ? page(reply, 200, language, text.doneTitle, `<p>${escapeHtml(text.done)}</p>`)
          : page(reply, 404, language, text.unknownTitle, `<p>${escapeHtml(text.unknown)}</p>`);
      },
    );
  });
}
