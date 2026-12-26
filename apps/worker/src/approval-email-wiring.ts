import { createSecretManagerCredentialResolver } from "@draft-loop/model-gateway";
import type { RunSnapshot } from "@draft-loop/orchestrator";
import { createPostgresTenantDirectory } from "@draft-loop/storage-postgres";

import {
  type ApprovalEmailRecipient,
  reachedApproval,
  sendApprovalEmails,
} from "./approval-email.js";
import { errorFields, logLine } from "./logging.js";
import { createBrevoMailSender, loggedMailSender, type MailConfig } from "./mail.js";

export interface ApprovalEmailWiring {
  readonly databaseUrl: string;
  readonly databaseSchema: string;
  readonly mail: MailConfig;
}

/**
 * The worker's approval email (#3429), from its mail sender and the tenant directory. Each call
 * opens a one-connection directory pool and closes it, since a run reaches approval rarely and the
 * worker's pool budget stays as it is. Never throws: a failure is logged.
 */
export function approvalEmailNotifier(wiring: ApprovalEmailWiring) {
  const { mail } = wiring;
  const resolveKey = createSecretManagerCredentialResolver({ secrets: { brevo: mail.keySecret } });
  const send = loggedMailSender(
    createBrevoMailSender({
      from: mail.from,
      apiKey: async () => {
        const key = await resolveKey("brevo");
        if (key === undefined) throw new Error("The mail key is missing.");
        return key;
      },
    }),
    {
      info: (fields, message) => console.info(logLine("INFO", message, fields)),
      warn: (fields, message) => console.warn(logLine("WARNING", message, fields)),
    },
  );
  return async (
    job: { readonly tenantId: string; readonly runId: string },
    run: RunSnapshot | undefined,
    before: RunSnapshot | undefined,
  ): Promise<void> => {
    if (run === undefined || !reachedApproval(run, before)) return;
    let directory: Awaited<ReturnType<typeof createPostgresTenantDirectory>> | undefined;
    try {
      directory = await createPostgresTenantDirectory({
        connectionString: wiring.databaseUrl,
        schema: wiring.databaseSchema,
        maxConnections: 1,
      });
      const opened = directory;
      await sendApprovalEmails(
        {
          recipients: async (organisationId) => {
            const recipients: ApprovalEmailRecipient[] = [];
            for (const member of await opened.listMembers(organisationId)) {
              if (member.status !== "active") continue;
              const key = { organisationId, memberId: member.memberId };
              if (!(await opened.memberSettings.readApprovalEmail(key))) continue;
              const language = await opened.memberSettings.readScreenLanguage(key);
              const secret = await opened.memberSettings.readApprovalEmailUnsubscribe(key);
              recipients.push({
                email: member.email,
                locale: language === "fr" ? "fr" : "en",
                ...(secret === undefined ? {} : { unsubscribe: { ...key, secret } }),
              });
            }
            return recipients;
          },
          send,
          serviceUrl: mail.serviceUrl,
        },
        job,
        run,
      );
    } catch (error) {
      console.error(logLine("ERROR", "approval email failed", { err: errorFields(error) }));
    } finally {
      await directory?.close().catch(() => undefined);
    }
  };
}
