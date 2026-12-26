/**
 * The approval email (#3409, #3429): when a run reaches the approval step, each active member of
 * its organisation who turned the email on gets one message with the round and a link to the run,
 * never the run's material: no job title, employer or job search name. It is sent once per arrival at approval: on the job that moves the run there.
 * A failure is logged and never reaches the run.
 */

import type { RunSnapshot } from "@draft-loop/orchestrator";

import type { MailLocale, MailMessage, MailTemplateId } from "./mail.js";

export interface ApprovalEmailRecipient {
  readonly email: string;
  readonly locale: MailLocale;
  /** The member's ids and unsubscribe secret, for the one-click link (#3430). */
  readonly unsubscribe?: {
    readonly organisationId: string;
    readonly memberId: string;
    readonly secret: string;
  };
}

/** The API's public route that turns the email off from its link; kept equal to the API's. */
export const approvalEmailUnsubscribePath = "/v1/approval-email/unsubscribe";

/** The one-click unsubscribe link for one member. */
export function approvalEmailUnsubscribeLink(
  serviceUrl: string,
  unsubscribe: NonNullable<ApprovalEmailRecipient["unsubscribe"]>,
): string {
  const base = serviceUrl.replace(/\/+$/u, "");
  const query = new URLSearchParams({
    organisation: unsubscribe.organisationId,
    member: unsubscribe.memberId,
    secret: unsubscribe.secret,
  });
  return `${base}${approvalEmailUnsubscribePath}?${query.toString()}`;
}

export interface ApprovalEmailPorts {
  /** The organisation's active members who turned the approval email on. */
  readonly recipients: (tenantId: string) => Promise<readonly ApprovalEmailRecipient[]>;
  /** Sends one message and logs it; resolves whether it was sent. */
  readonly send: (template: MailTemplateId, message: MailMessage) => Promise<boolean>;
  /** The service's public address, such as `https://redakloop.com`. */
  readonly serviceUrl: string;
}

/** Whether this job moved the run to the approval step, so its email goes out once. */
export function reachedApproval(
  run: Pick<RunSnapshot, "state"> | undefined,
  before: Pick<RunSnapshot, "state"> | undefined,
): boolean {
  return run?.state === "awaiting-approval" && before?.state !== "awaiting-approval";
}

/**
 * The link that opens the run's review. It names the run alone, after `#` so it reaches no server
 * log. Never add the workspace id: it is made from the job search's name, which can be a person's.
 */
export function approvalReviewLink(serviceUrl: string, runId: string): string {
  return `${serviceUrl.replace(/\/+$/u, "")}/#review=${encodeURIComponent(runId)}`;
}

/**
 * The message: the round and two links, the run's review and the one that stops the email. Without
 * an unsubscribe link, the second goes to the setting.
 */
export function approvalWaitEmail(input: {
  readonly locale: MailLocale;
  readonly round: number;
  readonly runId: string;
  readonly serviceUrl: string;
  readonly unsubscribeLink?: string;
}): Pick<MailMessage, "subject" | "text"> {
  const base = input.serviceUrl.replace(/\/+$/u, "");
  const review = approvalReviewLink(input.serviceUrl, input.runId);
  const settings = input.unsubscribeLink ?? `${base}/#coding-agents`;
  if (input.locale === "fr") {
    return {
      subject: "Un CV attend votre validation sur Redakloop",
      text: [
        "Bonjour,",
        "",
        `Une génération de CV est arrivée à l'étape de validation (tour ${input.round}). Elle attend vos décisions et votre validation.`,
        "",
        `Ouvrez la relecture : ${review}`,
        "Votre assistant peut aussi vous montrer la relecture et noter vos décisions ; la validation reste à vous.",
        "",
        `Vous recevez ce message parce que vous avez activé ces e-mails. Pour les arrêter : ${settings}`,
        "",
        "L'équipe Redakloop",
      ].join("\n"),
    };
  }
  return {
    subject: "A CV is waiting for your approval in Redakloop",
    text: [
      "Hello,",
      "",
      `A CV run reached the approval step (round ${input.round}). It waits for your decisions and your approval.`,
      "",
      `Open the review: ${review}`,
      "Your assistant can also show you the review and record your decisions; approving stays with you.",
      "",
      `You get this because you turned these emails on. To stop them: ${settings}`,
      "",
      "The Redakloop team",
    ].join("\n"),
  };
}

/** Emails each member who asked; resolves how many messages went out. */
export async function sendApprovalEmails(
  ports: ApprovalEmailPorts,
  job: { readonly tenantId: string; readonly runId: string },
  run: Pick<RunSnapshot, "round">,
): Promise<number> {
  let sent = 0;
  for (const recipient of await ports.recipients(job.tenantId)) {
    const unsubscribeLink =
      recipient.unsubscribe === undefined
        ? undefined
        : approvalEmailUnsubscribeLink(ports.serviceUrl, recipient.unsubscribe);
    const message = approvalWaitEmail({
      locale: recipient.locale,
      round: run.round,
      runId: job.runId,
      serviceUrl: ports.serviceUrl,
      ...(unsubscribeLink === undefined ? {} : { unsubscribeLink }),
    });
    const headers =
      unsubscribeLink === undefined
        ? undefined
        : {
            "List-Unsubscribe": `<${unsubscribeLink}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          };
    const mail: MailMessage = {
      to: recipient.email,
      lang: recipient.locale,
      ...message,
      ...(headers === undefined ? {} : { headers }),
    };
    if (await ports.send("run_awaiting_approval", mail)) sent += 1;
  }
  return sent;
}
