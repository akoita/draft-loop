import process from "node:process";
import { readRunBudgetCeiling } from "@draft-loop/application";
import { assistantCvEnabled } from "@draft-loop/application/assistant-cv/setting";
import { createPinnedUrlFetcher } from "@draft-loop/ingestion";
import { createGithubReader } from "@draft-loop/ingestion/github-repository";
import { hostedJobPageFetcher } from "@draft-loop/ingestion/hosted-page-fetcher";
import { enableParsedRunSnapshotCache } from "@draft-loop/orchestrator";
import {
  createPostgresTenantDirectory,
  enableRunStateCache,
  startConfiguredCloudSqlProxy,
} from "@draft-loop/storage-postgres";
import { readApiMail } from "./api-mail.js";
import { buildApi } from "./app.js";
import { readCoverLetterWriter } from "./application-material-routes.js";
import { readBetaAccountCap } from "./beta-sign-up-routes.js";
import { readBriefExtractionsPerDay } from "./brief-extraction-allowance.js";
import { readApiConfig, readHostedStorageConfig } from "./config.js";
import { readScreeningConfig } from "./content-screening-config.js";
import { contentScreeningSetup } from "./content-screening-service.js";
import { createFeedbackReplyMailer } from "./feedback-reply-mail.js";
import { openHostedTenants } from "./hosted-application.js";
import { identityAdminClientFromEnv, keycloakAccounts } from "./identity-accounts.js";
import { createInviteMailer, withInvitedAccount } from "./invite-mail.js";
import { readLegalPublisher } from "./legal-pages.js";
import { liveSpeechFrom, readLiveSpeechConfig } from "./live-speech-config.js";
import { readLiveMinutesPerDay } from "./live-voice-allowance.js";
import { readLocalModels } from "./local-models-config.js";
import { cloudLoggingOptions, errorFields } from "./logging.js";
import { readModelCallSwitch } from "./model-call-switch.js";
import { paymentsFrom, readPaymentsConfig } from "./payments-config.js";
import { readPreviousIssuers, withPreviousIssuers } from "./previous-issuers.js";
import { readPublicSite } from "./public-site.js";
import type { ApiAuthOptions } from "./request-auth.js";
import { readScreeningShadowConfig, screeningShadowFrom } from "./screening-shadow-config.js";
import { readServiceNoticeSecret, secretServiceNotice } from "./service-notice.js";
import { readSupportSettings } from "./support-config.js";
import { readSupportLimitsSecret, secretSupportLimits } from "./support-limits.js";
import { readApiRetainedModels, readTestingModels } from "./testing-models-config.js";
import { createWaitlistAccessMailer } from "./waitlist-access-mail.js";
import { createWaitlistConfirmMailer } from "./waitlist-confirm-mail.js";
import { cloudRunJobWake, noWake } from "./worker-wake.js";

const config = readApiConfig(process.env);
const supportSettings = readSupportSettings(process.env);
const supportLimitsSecret = readSupportLimitsSecret(process.env);
const briefExtractionsPerDay = readBriefExtractionsPerDay(process.env);
const localModels = readLocalModels(process.env);
const testingModels = readTestingModels(process.env);
const retainedModels = readApiRetainedModels(process.env);
const betaAccountCap = readBetaAccountCap(process.env);
// Beta invites and waitlist confirmations are emailed where the deployment sets a sender; a
// partial setting stops here.
const mail = readApiMail(process.env);
const legalPublisher = readLegalPublisher(process.env);
const publicSite = readPublicSite(process.env);
const serviceNoticeSecret = readServiceNoticeSecret(process.env);
const modelCallSwitch = readModelCallSwitch(process.env, {
  onReadError: (error) =>
    console.error(
      JSON.stringify({
        severity: "WARNING",
        message: "model call switch read failed",
        err: errorFields(error),
      }),
    ),
});
const liveSpeech = liveSpeechFrom(readLiveSpeechConfig(process.env));
const liveMinutesPerDay = readLiveMinutesPerDay(process.env);
const coverLetterWriter = readCoverLetterWriter(process.env);
const payments = paymentsFrom(readPaymentsConfig(process.env));
const storageConfig = readHostedStorageConfig(process.env, config.auth.mode);
// Read before anything opens, so an unknown mode stops the start.
const screening = {
  ...contentScreeningSetup(readScreeningConfig(process.env)),
  ...screeningShadowFrom(readScreeningShadowConfig(process.env)),
};
// On Cloud Run, the database URL names the connector's socket and the API signs in as its service
// identity; elsewhere this does nothing.
const cloudSql = await startConfiguredCloudSqlProxy(process.env, "iam");
// Public pages go through the separate page fetcher where one is deployed (#1837): the API itself
// has no route to the internet there.
const publicPageFetcher =
  config.pageFetcherUrl === undefined
    ? createPinnedUrlFetcher()
    : hostedJobPageFetcher({ endpoint: config.pageFetcherUrl });
const hosted = await openHostedTenants(
  storageConfig,
  readRunBudgetCeiling(process.env),
  {
    wake: config.workerJob === undefined ? noWake : cloudRunJobWake({ jobName: config.workerJob }),
    // The run is queued; the scheduled sweep starts the worker if this wake failed.
    onWakeError: (error) =>
      console.error(
        JSON.stringify({
          severity: "WARNING",
          message: "worker wake failed",
          err: errorFields(error),
        }),
      ),
  },
  screening,
  {
    ...(config.certifications === undefined ? {} : { certifications: config.certifications }),
    ...(config.repositoryFacts === undefined
      ? {}
      : {
          repositoryFacts: config.repositoryFacts,
          repositoryReader: createGithubReader(publicPageFetcher),
          repositoryWatch: config.repositoryWatch === true,
        }),
  },
);
// Sign-in resolves each member's organisation, the tenant their requests act in, from the directory.
const directory =
  config.auth.mode === "oidc"
    ? await createPostgresTenantDirectory({
        connectionString: storageConfig.databaseUrl,
        schema: storageConfig.databaseSchema,
        // Sign-in lookups are one short query each; two connections keep the instance's total low.
        maxConnections: 2,
      })
    : undefined;
const auth: ApiAuthOptions =
  config.auth.mode === "oidc" && directory !== undefined
    ? {
        ...config.auth,
        // Members recorded under the provider's earlier host still sign in (#169).
        resolveSignIn: withPreviousIssuers(
          directory.resolveSignIn,
          readPreviousIssuers(process.env.DRAFT_LOOP_OIDC_PREVIOUS_ISSUERS),
        ),
      }
    : { mode: "owner" };
// The identity provider's account client, which deletes a person's sign-in with their account
// (#3033) and prepares an invited person's sign-in (#3082); without it the sign-in account stays
// and the operator removes it, and invited people register at the provider themselves.
const identityAdminClient = identityAdminClientFromEnv(process.env);
const identityAccounts =
  config.auth.mode === "oidc" && identityAdminClient !== undefined
    ? keycloakAccounts({
        issuer: config.auth.issuer,
        ...identityAdminClient,
        webClientId: config.auth.webClientId,
        ...(mail === undefined ? {} : { screenUrl: `${mail.serviceUrl}/` }),
      })
    : undefined;
const prepareInvitedAccount =
  mail === undefined ? undefined : identityAccounts?.prepareInvitedAccount;
const logInviteSignInError = (error: unknown) =>
  console.error(
    JSON.stringify({
      severity: "WARNING",
      message: "invite sign-in not prepared",
      err: errorFields(error),
    }),
  );
const serverRelease =
  process.env.DRAFT_LOOP_SERVER_RELEASE?.trim() || process.env.K_REVISION?.trim() || undefined;
const serverReleasedOn = process.env.DRAFT_LOOP_SERVER_RELEASED_ON?.trim() || undefined;
const app = await buildApi({
  ownerToken: config.ownerToken,
  auth,
  logger: cloudLoggingOptions(undefined, process.env.GOOGLE_CLOUD_PROJECT?.trim()),
  rateLimits: config.rateLimits,
  support: supportSettings,
  ...(briefExtractionsPerDay === undefined ? {} : { briefExtractionsPerDay }),
  ...(supportLimitsSecret === undefined
    ? {}
    : {
        supportLimits: secretSupportLimits({
          secret: supportLimitsSecret,
          // An unreadable or invalid value keeps the environment's limits, and says so.
          onReadError: (error) =>
            console.error(
              JSON.stringify({
                severity: "WARNING",
                message: "support limits read failed",
                err: errorFields(error),
              }),
            ),
        }),
      }),
  // The release a feedback note records (#2875): the deploy's own name for it, else Cloud Run's
  // revision.
  ...(serverRelease === undefined ? {} : { serverRelease }),
  ...(serverReleasedOn === undefined ? {} : { serverReleasedOn }),
  tenants: {
    ...hosted.tenants,
    ...(config.pageFetcherUrl === undefined ? {} : { jobPageFetcher: publicPageFetcher }),
  },
  ...(directory === undefined
    ? {}
    : {
        directory,
        ...(identityAccounts === undefined ? {} : { identityAccounts }),
        memberSettings: directory.memberSettings,
        feedback: directory.feedback,
        betaInvites: {
          invites: directory.betaInvites,
          cap: betaAccountCap,
          ...(prepareInvitedAccount === undefined ? {} : { prepareInvitedAccount }),
        },
        ...(mail === undefined
          ? {}
          : {
              inviteMailer:
                prepareInvitedAccount === undefined
                  ? createInviteMailer(mail)
                  : withInvitedAccount(
                      createInviteMailer(mail),
                      prepareInvitedAccount,
                      logInviteSignInError,
                    ),
              waitlistConfirmMailer: createWaitlistConfirmMailer(mail),
              waitlistAccessMailer: createWaitlistAccessMailer(mail),
              feedbackReplyMailer: createFeedbackReplyMailer(mail),
            }),
        // The waitlist and the public landing page exist only while the beta is open (#2567).
        ...(betaAccountCap > 0 ? { betaWaitlist: directory.betaWaitlist } : {}),
        organisationActivity: directory.organisationActivity,
        usageFunnel: directory.usageFunnel,
        supportUsage: directory.supportUsage,
        liveVoiceUsage: directory.liveVoiceUsage,
        coverLetterChecks: directory.coverLetterChecks,
      }),
  ...(config.webRoot === undefined ? {} : { webRoot: config.webRoot }),
  ...(legalPublisher === undefined ? {} : { legalPublisher }),
  publicSite,
  modelCallSwitch,
  ...(serviceNoticeSecret === undefined
    ? {}
    : {
        serviceNotice: secretServiceNotice({
          secret: serviceNoticeSecret,
          onReadError: (error) =>
            console.error(
              JSON.stringify({
                severity: "WARNING",
                message: "service notice read failed",
                err: errorFields(error),
              }),
            ),
        }),
      }),
  ...(config.speechModelRoot === undefined ? {} : { speechModelRoot: config.speechModelRoot }),
  ...(localModels.length === 0 ? {} : { localModels }),
  testingModels,
  retainedModels,
  ...(liveSpeech === undefined ? {} : { liveSpeech, liveMinutesPerDay }),
  ...(payments === undefined
    ? {}
    : { payments: payments.checkout, paymentEvents: payments.events }),
  coverLetterWriter,
  assistantCv: assistantCvEnabled(),
});

// Cloud Run sends SIGTERM before stopping an instance; finish in-flight requests, then exit.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    void app
      .close()
      .then(() => directory?.close())
      .then(() => hosted.close())
      .finally(() => cloudSql.close())
      .then(() => process.exit(0));
  });
}

// A review read loads the same run several times; the API keeps the last two large runs.
enableRunStateCache();
enableParsedRunSnapshotCache();
await app.listen({ host: config.host, port: config.port });
