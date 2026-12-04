/**
 * The approval email (#3409, #3429): when a run reaches the approval step, each active member of
 * its organisation who turned the email on gets one message with the round and a link, never the
 * run's material. It is sent once per arrival at approval: on the job that moves the run there.
 * A failure is logged and never reaches the run.
 */

import type { RunSnapshot } from "@draft-loop/orchestrator";

import type { MailLocale, MailMessage, MailTemplateId } from "./mail.js";

export interface ApprovalEmailRecipient {
  readonly email: string;
  readonly locale: MailLocale;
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

/** The message: the round and two links, the run's review and the setting that stops it. */
export function approvalWaitEmail(input: {
  readonly locale: MailLocale;
  readonly round: number;
  readonly serviceUrl: string;
}): Pick<MailMessage, "subject" | "text"> {
  const base = input.serviceUrl.replace(/\/+$/u, "");
  const settings = `${base}/#coding-agents`;
  if (input.locale === "fr") {
    return {
      subject: "Un CV attend votre validation sur Redakloop",
      text: [
        "Bonjour,",
        "",
        `Une génération de CV est arrivée à l'étape de validation (tour ${input.round}). Elle attend vos décisions et votre validation.`,
        "",
        `Ouvrez Redakloop pour la relire : ${base}`,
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
      `Open Redakloop to review it: ${base}`,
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
  job: { readonly tenantId: string },
  run: Pick<RunSnapshot, "round">,
): Promise<number> {
  let sent = 0;
  for (const recipient of await ports.recipients(job.tenantId)) {
    const message = approvalWaitEmail({
      locale: recipient.locale,
      round: run.round,
      serviceUrl: ports.serviceUrl,
    });
    if (await ports.send("run_awaiting_approval", { to: recipient.email, ...message })) sent += 1;
  }
  return sent;
}
