import {
  type ApiClient,
  ApiRequestError,
  type ApiResponse,
  type ApiSchemas,
  describeError,
} from "@draft-loop/client-core/api-client";
import { applicationSummary } from "@draft-loop/client-core/application-summary";
import { deriveModelLineage } from "@draft-loop/domain";
import type { ApplicationSummaryView } from "@draft-loop/ui/application-contract";
import { maximumApplicationJobTextLength } from "@draft-loop/ui/application-job-contract";
import { newestApplicationRunId } from "@draft-loop/ui/application-run-order";
import type {
  BridgeCapability,
  BridgeCommand,
  BridgeErrorCode,
  BridgeResult,
  NativeBridge,
  OpportunityCreateSource,
  RunStatus,
} from "@draft-loop/ui/bridge";
import {
  projectLatestOpportunity,
  projectOpportunityRecord,
} from "@draft-loop/ui/opportunity-projection";
import { t } from "@lingui/core/macro";
import {
  createActivityFeedAnswers,
  hostedActivityFeedCapabilities,
  isActivityFeedCommand,
} from "./activity-feed-bridge.js";
import {
  createApplicationFolderAnswers,
  hostedApplicationFolderCapabilities,
  isApplicationFolderCommand,
} from "./application-folder-bridge.js";
import { Refusal, refuse } from "./bridge-refusal.js";
import {
  createCoverLetterCheckAnswers,
  hostedCoverLetterCheckCapabilities,
  isCoverLetterCheckCommand,
} from "./cover-letter-check-bridge.js";
import {
  createCoverLetterKitAnswers,
  hostedCoverLetterKitCapabilities,
  isCoverLetterKitCommand,
} from "./cover-letter-kit-bridge.js";
import {
  createFactSuggestionAnswers,
  hostedFactSuggestionCapabilities,
  isFactSuggestionCommand,
} from "./fact-suggestions-bridge.js";
import {
  createFactUsageAnswers,
  hostedFactUsageCapabilities,
  isFactUsageCommand,
} from "./fact-usage-bridge.js";
import {
  createFindingsReportAnswers,
  hostedFindingsReportCapabilities,
  isFindingsReportCommand,
} from "./findings-report-bridge.js";
import { existingJobPageApplication } from "./job-page-duplicate.js";
import {
  createKnowledgeAnswers,
  hostedKnowledgeCapabilities,
  isKnowledgeCommand,
  type PickFile,
} from "./knowledge-bridge.js";
import { createLedgerAnswers, hostedLedgerCapabilities, isLedgerCommand } from "./ledger-bridge.js";
import {
  createProfileAnswers,
  hostedProfileCapabilities,
  isProfileCommand,
} from "./profile-bridge.js";
import { createReviewActions, type DownloadFile } from "./review-actions.js";
import {
  createRunRequirementEvidenceAnswers,
  hostedRunRequirementEvidenceCapabilities,
  isRunRequirementEvidenceCommand,
} from "./run-requirement-evidence-bridge.js";
import {
  createRunTraceAnswers,
  hostedRunTraceCapabilities,
  isRunTraceCommand,
} from "./run-trace-bridge.js";
import { saveFile } from "./save-file.js";
import { sourceMediaType } from "./sources-model.js";
import { ownerWorkspaceId, ownerWorkspaceName } from "./workspace-model.js";

/**
 * The commands the hosted service can serve today. Everything else the shared screens offer, such
 * as folders, recent workspaces, provider keys and local models, stays hidden by capability.
 */
export const hostedBridgeCapabilities = [
  "workspace.configure-models",
  "writing-policy.read",
  "writing-policy.save",
  "application.list",
  "application.get",
  "application.job",
  "application.job-copy",
  "application.job-replace",
  "application.create",
  "application.archive",
  "application.rename",
  "application.set-models",
  "application.set-language",
  "application.choose-run",
  "application.move",
  ...hostedCoverLetterCheckCapabilities,
  ...hostedApplicationFolderCapabilities,
  ...hostedFactUsageCapabilities,
  ...hostedFactSuggestionCapabilities,
  ...hostedLedgerCapabilities,
  ...hostedKnowledgeCapabilities,
  "opportunity.create",
  "opportunity.get",
  "opportunity.list",
  "opportunity.latest",
  "opportunity.edit",
  "opportunity.review",
  ...hostedProfileCapabilities,
  "run.status",
  "run.start",
  "run.pause",
  "run.resume",
  "run.stop",
  ...hostedRunTraceCapabilities,
  ...hostedFindingsReportCapabilities,
  ...hostedActivityFeedCapabilities,
  ...hostedRunRequirementEvidenceCapabilities,
  ...hostedCoverLetterKitCapabilities,
  "review.load",
  "review.dispatch",
  "models.list",
  "models.preview-independence",
  "models.profile-support",
] as const satisfies readonly BridgeCapability[];

export interface HttpBridgeOptions {
  readonly client: ApiClient;
  /**
   * Hears every refusal the API answers, with its own code, so the shell can show its plan,
   * consent and screening panels; the screens only get the port's code and the API's message.
   */
  readonly onRefusal?: (error: ApiRequestError, command: string) => void;
  /** Hears each command that succeeds, so the shell can drop a refusal a retry has resolved. */
  readonly onSucceeded?: (command: string) => void;
  /** A fresh key for each run start, so a retried request never begins a second run. */
  readonly idempotencyKey?: () => string;
  /**
   * The workspace a review load opens when it names none, as the desktop opens its active one;
   * the owner's workspace when unset.
   */
  readonly workspaceId?: string;
  /**
   * The name the screens show for `workspaceId`, read on each load so a rename shows at once. The
   * API names a record by its id, which a person never chose (#3197).
   */
  readonly workspaceName?: () => string | undefined;
  /** Opens a file picker for a career evidence upload; the browser's own file input when unset. */
  readonly pickFile?: PickFile;
  /** Saves an exported document; the browser's download when unset. */
  readonly download?: DownloadFile;
}

/** The policy's text and identity, without the dates the editor does not show. */
const pick = ({ content, version, checksum }: ApiSchemas["WritingPolicy"]) => ({
  content,
  version,
  checksum,
});

const hostedCompany = (company: string): "anthropic" | "openai" | "local" =>
  company === "anthropic" || company === "openai" || company === "local"
    ? company
    : refuse(t`This service runs Anthropic, OpenAI and its own local models only.`);

function errorCode(status: number): BridgeErrorCode {
  if (status === 404) return "not-found";
  if (status === 401 || status === 403) return "permission-denied";
  return "operation-failed";
}

type Application = ApiSchemas["Application"];

/** An exact profile reference as the API takes it, keeping a chosen reasoning level. */
function apiProfileReference(reference: {
  readonly id: string;
  readonly version: number;
  readonly effort?: ApiSchemas["CatalogModel"]["effortLevels"][number] | undefined;
}) {
  const exact = { id: reference.id, version: reference.version };
  return reference.effort === undefined ? exact : { ...exact, effort: reference.effort };
}

export { applicationSummary };

/** Desktop and hosted runs share their states, except that queued work reads as drafting. */
function runStatus(workspaceId: string, run: ApiSchemas["Run"] | undefined): RunStatus {
  if (run === undefined) {
    return { workspaceId, runId: null, state: "collecting", round: 0, approval: "pending" };
  }
  const state = run.state === "collecting" || run.state === "ingesting" ? "drafting" : run.state;
  return {
    workspaceId,
    runId: run.runId,
    state: state as RunStatus["state"],
    round: run.round,
    approval: run.approval,
  };
}

/** The application's newest reviewed brief, the one a run starts from. */
function reviewedBrief(application: Application) {
  const reviewed = application.briefs
    .filter(({ status }) => status === "reviewed")
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
  return reviewed === undefined
    ? undefined
    : { briefId: reviewed.briefId, version: reviewed.latestVersion };
}

/** Until the shared review reaches the web (sprint 1p), only a start goes through the screens. */

/** The API's job read back as the shared screens' answer, cut to what crosses the bridge. */
function applicationJobResult(
  workspaceId: string,
  job: ApiResponse<"GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job">,
) {
  const truncated = job.text !== null && job.text.length > maximumApplicationJobTextLength;
  const { earlier } = job;
  return {
    workspaceId,
    origin: job.origin,
    text: truncated ? (job.text?.slice(0, maximumApplicationJobTextLength) ?? null) : job.text,
    truncated,
    url: job.url,
    savedAt: job.savedAt,
    copySource: job.copySource,
    earlier:
      earlier === null
        ? null
        : { ...earlier, text: earlier.text.slice(0, maximumApplicationJobTextLength) },
    // An older server sends no AI instructions; the screens then show no notice (#3336).
    ...((job.aiInstructions?.instructions.length ?? 0) === 0
      ? {}
      : { aiInstructions: job.aiInstructions?.instructions }),
  };
}

/** The API's own source kinds; a URL, a file or a job file needs the desktop. */
/**
 * A source the hosted service takes as the screens send it. A job page comes only as the
 * application's own job, under the approval kept with it, never as an address named here.
 */
function hostedSource(source: OpportunityCreateSource) {
  if (source.kind === "pasted-content" || source.kind === "candidate-input") return source;
  return refuse(t`The hosted service takes a job as the application's own job or pasted text.`);
}

/**
 * The shared screens' commands over the hosted API (ADR 0011, D9). It answers in the desktop
 * host's shapes, and `createCapabilityPort` runs every answer through the same exact-key
 * normalizers as the desktop's, so the screens cannot tell the hosts apart.
 */
export function createHttpBridge(options: HttpBridgeOptions): NativeBridge {
  const { client } = options;
  const idempotencyKey = options.idempotencyKey ?? (() => globalThis.crypto.randomUUID());
  const answerKnowledge = createKnowledgeAnswers(client, options.pickFile);
  const answerProfile = createProfileAnswers(client);
  const answerFolder = createApplicationFolderAnswers(client);
  const answerFactUsage = createFactUsageAnswers(client);
  const answerCoverLetterCheck = createCoverLetterCheckAnswers(client);
  const answerFactSuggestions = createFactSuggestionAnswers(client);
  const answerLedger = createLedgerAnswers(client);
  const answerRunTrace = createRunTraceAnswers(client);
  const answerFindingsReport = createFindingsReportAnswers(client, options.download ?? saveFile);
  const answerActivityFeed = createActivityFeedAnswers(client);
  const answerRequirementEvidence = createRunRequirementEvidenceAnswers(client);
  const reviewAction = createReviewActions(client, idempotencyKey, options.download ?? saveFile);
  const answerCoverLetterKit = createCoverLetterKitAnswers(client, options.download ?? saveFile);

  /** The run as the server projects it, with the workspace named in words, never by its id. */
  const reviewState = async (
    workspaceId: string,
    query: { readonly applicationId?: string; readonly runId?: string },
  ) => {
    const state = await client.call("GET /v1/workspaces/{workspaceId}/review-state", {
      path: { workspaceId },
      query,
    });
    const name =
      workspaceId === ownerWorkspaceId
        ? ownerWorkspaceName()
        : workspaceId === options.workspaceId
          ? options.workspaceName?.()
          : undefined;
    return name === undefined ? state : { ...state, workspaceName: name };
  };
  const applications = async (workspaceId: string) =>
    (await client.call("GET /v1/workspaces/{workspaceId}/applications", { path: { workspaceId } }))
      .applications;
  const application = (workspaceId: string, applicationId: string) =>
    client.call("GET /v1/workspaces/{workspaceId}/applications/{applicationId}", {
      path: { workspaceId, applicationId },
    });
  /** The named application, or the workspace's default one. */
  const scopedApplication = async (workspaceId: string, applicationId: string | undefined) => {
    if (applicationId !== undefined) return application(workspaceId, applicationId);
    const fallback = (await applications(workspaceId)).find(({ isDefault }) => isDefault);
    return fallback ?? refuse(t`The workspace has no default application.`);
  };
  const brief = (workspaceId: string, briefId: string, version?: number) =>
    client.call("GET /v1/workspaces/{workspaceId}/opportunities/{briefId}", {
      path: { workspaceId, briefId },
      ...(version === undefined ? {} : { query: { version } }),
    });
  const record = (workspaceId: string, application: Application) => ({
    workspaceId,
    application: applicationSummary(application),
  });
  const run = (workspaceId: string, runId: string) =>
    client.call("GET /v1/workspaces/{workspaceId}/runs/{runId}", {
      path: { workspaceId, runId },
    });

  async function answer(command: BridgeCommand): Promise<unknown> {
    if (isKnowledgeCommand(command)) return answerKnowledge(command);
    if (isProfileCommand(command)) return answerProfile(command);
    if (isApplicationFolderCommand(command)) return answerFolder(command);
    if (isFactUsageCommand(command)) return answerFactUsage(command);
    if (isCoverLetterCheckCommand(command)) return answerCoverLetterCheck(command);
    if (isFactSuggestionCommand(command)) return answerFactSuggestions(command);
    if (isLedgerCommand(command)) return answerLedger(command);
    if (isRunTraceCommand(command)) return answerRunTrace(command);
    if (isFindingsReportCommand(command)) return answerFindingsReport(command);
    if (isActivityFeedCommand(command)) return answerActivityFeed(command);
    if (isRunRequirementEvidenceCommand(command)) return answerRequirementEvidence(command);
    if (isCoverLetterKitCommand(command)) return answerCoverLetterKit(command);
    switch (command.type) {
      case "application.list": {
        const { workspaceId } = command.input;
        return {
          workspaceId,
          applications: (await applications(workspaceId)).map(applicationSummary),
        };
      }
      case "application.get": {
        const { workspaceId, applicationId } = command.input;
        return record(workspaceId, await application(workspaceId, applicationId));
      }
      case "application.job": {
        const { workspaceId } = command.input;
        const scoped = await scopedApplication(workspaceId, command.input.applicationId);
        const job = await client.call(
          "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job",
          { path: { workspaceId, applicationId: scoped.id } },
        );
        return applicationJobResult(workspaceId, job);
      }
      case "application.job-copy": {
        const { workspaceId, text } = command.input;
        const scoped = await scopedApplication(workspaceId, command.input.applicationId);
        const job = await client.call(
          "POST /v1/workspaces/{workspaceId}/applications/{applicationId}/job/copy",
          {
            path: { workspaceId, applicationId: scoped.id },
            body: text === undefined ? {} : { text },
          },
        );
        return applicationJobResult(workspaceId, job);
      }
      case "application.job-replace": {
        const { workspaceId, jobText, jobUrl, jobFile } = command.input;
        const scoped = await scopedApplication(workspaceId, command.input.applicationId);
        const path = { workspaceId, applicationId: scoped.id };
        if (jobFile !== undefined) {
          const contentType = sourceMediaType(jobFile.name);
          if (contentType === undefined) {
            return refuse(t`Attach a PDF, DOCX, Markdown or plain text file.`);
          }
          // The API reads the file's text and keeps it as the job; the file is not stored.
          const job = await client.call(
            "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/job/from-file",
            {
              path,
              query: { fileName: jobFile.name },
              body: new Blob([new Uint8Array(jobFile.bytes)], { type: contentType }),
              contentType,
            },
          );
          return applicationJobResult(workspaceId, job);
        }
        const job = await client.call(
          "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/job",
          {
            path,
            // The person approved fetching the address in the form that gave it.
            body:
              jobUrl === undefined ? { jobText: jobText ?? "" } : { jobUrl, jobUrlApproved: true },
          },
        );
        return applicationJobResult(workspaceId, job);
      }
      case "application.create": {
        const { workspaceId, name, jobText, jobFile, jobUrl } = command.input;
        if (jobUrl !== undefined) {
          // The same address again opens the application already kept for it (#2942).
          const existing = await existingJobPageApplication(client, workspaceId, jobUrl);
          if (existing !== undefined) return record(workspaceId, existing);
          // The address and the person's approval are kept; the page is fetched at extraction.
          const created = await client.call("POST /v1/workspaces/{workspaceId}/applications", {
            path: { workspaceId },
            body: { name, jobUrl, jobUrlApproved: true },
          });
          return record(workspaceId, created);
        }
        if (jobFile !== undefined) {
          const contentType = sourceMediaType(jobFile.name);
          if (contentType === undefined) {
            return refuse(t`Attach a PDF, DOCX, Markdown or plain text file.`);
          }
          // The API reads the file's text and keeps it as pasted text; the file is not stored.
          const created = await client.call(
            "POST /v1/workspaces/{workspaceId}/applications/from-file",
            {
              path: { workspaceId },
              query: { name, fileName: jobFile.name },
              body: new Blob([new Uint8Array(jobFile.bytes)], { type: contentType }),
              contentType,
            },
          );
          return record(workspaceId, created);
        }
        if (jobText === undefined) return refuse(t`Paste the job description first.`);
        const created = await client.call("POST /v1/workspaces/{workspaceId}/applications", {
          path: { workspaceId },
          body: { name, jobText },
        });
        return record(workspaceId, created);
      }
      case "application.archive":
      case "application.rename":
      case "application.move": {
        const { workspaceId, applicationId } = command.input;
        const updated = await client.call(
          "PATCH /v1/workspaces/{workspaceId}/applications/{applicationId}",
          {
            path: { workspaceId, applicationId },
            body:
              command.type === "application.archive"
                ? { archived: command.input.archived }
                : command.type === "application.move"
                  ? { folderId: command.input.folderId }
                  : { name: command.input.name },
          },
        );
        return record(workspaceId, updated);
      }
      case "application.set-models": {
        const { workspaceId, applicationId, modelProfiles } = command.input;
        const updated = await client.call(
          "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/models",
          {
            path: { workspaceId, applicationId },
            body: {
              modelProfiles:
                modelProfiles === null
                  ? null
                  : {
                      author: apiProfileReference(modelProfiles.author),
                      critic: apiProfileReference(modelProfiles.critic),
                    },
            },
          },
        );
        return record(workspaceId, updated);
      }
      case "application.set-language": {
        const { workspaceId, applicationId, language } = command.input;
        const updated = await client.call(
          "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/language",
          { path: { workspaceId, applicationId }, body: { language } },
        );
        return record(workspaceId, updated);
      }
      case "application.choose-run": {
        const { workspaceId, applicationId, runId, reason } = command.input;
        const updated = await client.call(
          "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/chosen-run",
          {
            path: { workspaceId, applicationId },
            body: { runId, ...(reason === undefined ? {} : { reason }) },
          },
        );
        return record(workspaceId, updated);
      }
      case "opportunity.create": {
        const { workspaceId, applicationId } = command.input;
        const sources = [];
        for (const source of command.input.sources) {
          if (source.kind !== "workspace-job-description") {
            sources.push(hostedSource(source));
            continue;
          }
          // The application's own job: the hosted service keeps pasted text in its record, or an
          // approved job page that it fetches now, once.
          const scoped = await scopedApplication(workspaceId, applicationId);
          const job = await client.call(
            "GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job",
            { path: { workspaceId, applicationId: scoped.id } },
          );
          // A job page the person pasted, because the service could not read it, is read as
          // pasted text: fetching the page again would fail the same way.
          const pastedCopy = job.origin === "url" && job.copySource === "pasted" ? job.text : null;
          if (job.origin === "url" && job.url !== null && pastedCopy === null) {
            sources.push({
              id: source.id,
              kind: "approved-url" as const,
              classification: "job-posting" as const,
              url: job.url,
              approved: true as const,
              ...(source.capturedAt === undefined ? {} : { capturedAt: source.capturedAt }),
            });
            continue;
          }
          const text = pastedCopy ?? job.text;
          if (text === null) return refuse(t`Paste this application's job description first.`);
          sources.push({
            id: source.id,
            kind: "pasted-content" as const,
            classification: source.classification,
            content: text,
            ...(source.capturedAt === undefined ? {} : { capturedAt: source.capturedAt }),
          });
        }
        const created = await client.call("POST /v1/workspaces/{workspaceId}/opportunities", {
          path: { workspaceId },
          body: {
            sources,
            ...(applicationId === undefined ? {} : { applicationId }),
          },
        });
        return projectOpportunityRecord(workspaceId, created, refuse);
      }
      case "opportunity.get": {
        const { workspaceId, briefId, version } = command.input;
        return projectOpportunityRecord(
          workspaceId,
          await brief(workspaceId, briefId, version),
          refuse,
        );
      }
      case "opportunity.list": {
        const { workspaceId, briefId } = command.input;
        const { versions } = await client.call(
          "GET /v1/workspaces/{workspaceId}/opportunities/{briefId}/versions",
          { path: { workspaceId, briefId } },
        );
        // The list carries each version's dates only, so each version is read for its record.
        const records = await Promise.all(
          versions.map(({ version }) => brief(workspaceId, briefId, version)),
        );
        return {
          workspaceId,
          briefId,
          versions: records.map((value) => projectOpportunityRecord(workspaceId, value, refuse)),
        };
      }
      case "opportunity.latest": {
        const { workspaceId } = command.input;
        const scoped = await scopedApplication(workspaceId, command.input.applicationId);
        const newest = scoped.briefs.reduce<Application["briefs"][number] | undefined>(
          (latest, candidate) =>
            latest === undefined || Date.parse(candidate.createdAt) >= Date.parse(latest.createdAt)
              ? candidate
              : latest,
          undefined,
        );
        if (newest === undefined) return null;
        return projectLatestOpportunity(workspaceId, await brief(workspaceId, newest.briefId));
      }
      case "opportunity.edit": {
        const { workspaceId, briefId, expectedVersion, patch } = command.input;
        const edited = await client.call(
          "PATCH /v1/workspaces/{workspaceId}/opportunities/{briefId}",
          { path: { workspaceId, briefId }, body: { expectedVersion, patch } },
        );
        return projectOpportunityRecord(workspaceId, edited, refuse);
      }
      case "opportunity.review": {
        const { workspaceId, briefId, expectedVersion } = command.input;
        const reviewed = await client.call(
          "POST /v1/workspaces/{workspaceId}/opportunities/{briefId}/review",
          { path: { workspaceId, briefId }, body: { expectedVersion } },
        );
        return projectOpportunityRecord(workspaceId, reviewed, refuse);
      }
      case "run.status": {
        const { workspaceId, runId } = command.input;
        if (runId !== undefined) return runStatus(workspaceId, await run(workspaceId, runId));
        // Without a run named, the workspace's newest run, as the desktop's status reads it.
        const runs = (await applications(workspaceId)).flatMap((each) => each.runs);
        const newest = newestApplicationRunId(runs);
        return runStatus(workspaceId, newest === null ? undefined : await run(workspaceId, newest));
      }
      case "run.start": {
        const { workspaceId, applicationId, opportunityBrief, candidateProfile } = command.input;
        if (command.input.writingPolicyOverrideChecksum !== undefined) {
          return refuse(t`A one-run writing policy cannot be used on the hosted service yet.`);
        }
        const begun = await client.call("POST /v1/workspaces/{workspaceId}/runs", {
          path: { workspaceId },
          header: { "idempotency-key": idempotencyKey() },
          body: {
            ...(applicationId === undefined ? {} : { applicationId }),
            ...(opportunityBrief === undefined
              ? {}
              : { opportunityBrief: { ...opportunityBrief } }),
            ...(candidateProfile === undefined
              ? {}
              : { candidateProfile: { ...candidateProfile } }),
          },
        });
        return runStatus(workspaceId, begun);
      }
      case "run.pause":
      case "run.resume":
      case "run.stop": {
        const { workspaceId, runId } = command.input;
        const path = { workspaceId, runId };
        const changed =
          command.type === "run.pause"
            ? await client.call("POST /v1/workspaces/{workspaceId}/runs/{runId}/pause", { path })
            : command.type === "run.resume"
              ? await client.call("POST /v1/workspaces/{workspaceId}/runs/{runId}/resume", {
                  path,
                  // Resuming queues the run again, so a retry must not queue it twice.
                  header: { "idempotency-key": idempotencyKey() },
                })
              : await client.call("POST /v1/workspaces/{workspaceId}/runs/{runId}/stop", { path });
        return runStatus(workspaceId, changed);
      }
      case "models.list": {
        const { provider } = command.input;
        if (provider !== "anthropic" && provider !== "openai" && provider !== "local") {
          return refuse(t`This service runs Anthropic, OpenAI and its own local models only.`);
        }
        const catalog = await client.call("GET /v1/model-catalog", {});
        // Local models are the ones the deployment declares on its own endpoint.
        const ids =
          provider === "local"
            ? catalog.localModels
            : [
                ...new Set(
                  catalog.models
                    .filter(({ company }) => company === provider)
                    .map(({ model }) => model),
                ),
              ];
        return {
          provider,
          models: ids.map((id) => ({ id })),
          truncated: false,
          source: "live",
          retrievedAt: new Date().toISOString(),
        };
      }
      case "models.preview-independence": {
        const authorLineage = deriveModelLineage(command.input.author);
        const criticLineage = deriveModelLineage(command.input.critic);
        return { authorLineage, criticLineage, lineagesDistinct: authorLineage !== criticLineage };
      }
      case "models.profile-support": {
        const catalog = await client.call("GET /v1/model-catalog", {});
        return {
          workspaceId: command.input.workspaceId,
          // The hosted service reaches both companies with its own keys, never a person's session.
          authModes: { anthropic: "api-key", openai: "api-key" },
          profiles: catalog.models.map(({ id, version }) => ({ id, version, supported: true })),
          presetIds: catalog.presets.map(({ id }) => id),
        };
      }
      case "workspace.configure-models": {
        const { workspaceId, independenceOverrideRationale } = command.input;
        if (command.input.localEndpoint !== undefined) {
          return refuse(
            t`Local models run on this service's own endpoint; leave the address empty.`,
          );
        }
        if (
          command.input.authorLineage !== undefined ||
          command.input.criticLineage !== undefined
        ) {
          return refuse(t`The hosted service derives each model's lineage itself.`);
        }
        const changed = await client.call("PATCH /v1/workspaces/{workspaceId}/models", {
          path: { workspaceId },
          body: {
            author: {
              company: hostedCompany(command.input.authorCompany),
              model: command.input.authorModel,
            },
            critic: {
              company: hostedCompany(command.input.criticCompany),
              model: command.input.criticModel,
            },
            ...(independenceOverrideRationale === undefined
              ? {}
              : { independenceOverrideRationale }),
          },
        });
        // The screens address the workspace by the id they asked with, never the driver's own.
        return {
          workspaceId,
          authorCompany: changed.author.company,
          authorModel: changed.author.model,
          criticCompany: changed.critic.company,
          criticModel: changed.critic.model,
          localEndpoint: null,
        };
      }
      case "writing-policy.read": {
        const { workspaceId, checksum } = command.input;
        if (checksum !== undefined) {
          // An exact version from the history: a missing one is an error, never the template.
          const version = await client.call(
            "GET /v1/workspaces/{workspaceId}/writing-policy/versions/{checksum}",
            { path: { workspaceId, checksum } },
          );
          return { workspaceId, ...pick(version), isDefaultTemplate: false };
        }
        try {
          const active = await client.call("GET /v1/workspaces/{workspaceId}/writing-policy", {
            path: { workspaceId },
          });
          return { workspaceId, ...pick(active), isDefaultTemplate: false };
        } catch (error) {
          if (!(error instanceof ApiRequestError) || error.status !== 404) throw error;
        }
        // Nothing saved yet: the editor starts from the template, and reading it saves nothing.
        const { content } = await client.call("GET /v1/writing-policy-template", {});
        return { workspaceId, content, version: null, checksum: null, isDefaultTemplate: true };
      }
      case "writing-policy.save": {
        const { workspaceId, content } = command.input;
        const saved = await client.call("PUT /v1/workspaces/{workspaceId}/writing-policy", {
          path: { workspaceId },
          body: { content },
        });
        return { workspaceId, version: saved.version, checksum: saved.checksum };
      }
      case "review.load": {
        // The server projects the review as the desktop host does; the port validates each field.
        const { applicationId, runId } = command.input;
        return reviewState(command.input.workspaceId ?? options.workspaceId ?? ownerWorkspaceId, {
          ...(applicationId === undefined ? {} : { applicationId }),
          ...(runId === undefined ? {} : { runId }),
        });
      }
      case "review.dispatch": {
        const { workspaceId, action, applicationId, runId } = command.input;
        if (action.type !== "start") {
          await reviewAction(workspaceId, runId, action);
          // The run as the server now holds it, decisions and edits included; before the first
          // run, the start state.
          return reviewState(workspaceId, {
            ...(applicationId === undefined ? {} : { applicationId }),
            ...(runId === "pending" ? {} : { runId }),
          });
        }
        if (action.pageTarget !== undefined) {
          return refuse(t`Set the draft's length in the writing policy on the hosted service.`);
        }
        if (action.requirementsSource === "job-description") {
          return refuse(t`The hosted service starts a run from the reviewed requirements.`);
        }
        const scoped = await scopedApplication(workspaceId, command.input.applicationId);
        const opportunityBrief =
          reviewedBrief(scoped) ?? refuse(t`Review this application's requirements first.`);
        const { modelProfiles, candidateProfile } = action;
        // The simple path turns autopilot on for the person before the run starts (#3602).
        if (action.autopilot === true) {
          await client.call("PUT /v1/workspaces/{workspaceId}/autopilot", {
            path: { workspaceId },
            body: { enabled: true },
          });
        }
        await client.call("POST /v1/workspaces/{workspaceId}/runs", {
          path: { workspaceId },
          header: { "idempotency-key": idempotencyKey() },
          body: {
            applicationId: scoped.id,
            opportunityBrief,
            ...(candidateProfile === undefined
              ? {}
              : { candidateProfile: { ...candidateProfile } }),
            ...(modelProfiles === undefined
              ? {}
              : {
                  modelProfiles: {
                    author: apiProfileReference(modelProfiles.author),
                    critic: apiProfileReference(modelProfiles.critic),
                  },
                }),
          },
        });
        // The started run is the application's newest, so the screens load it as they do after a
        // desktop start.
        return reviewState(workspaceId, { applicationId: scoped.id });
      }
      default:
        throw new Refusal(
          "capability-unavailable",
          t`This is not available on the hosted service yet.`,
        );
    }
  }

  return {
    capabilities: hostedBridgeCapabilities,
    invoke: async (command): Promise<BridgeResult<unknown>> => {
      try {
        const value = await answer(command);
        options.onSucceeded?.(command.type);
        return { ok: true, value };
      } catch (error) {
        if (error instanceof Refusal) {
          return { ok: false, error: { code: error.code, message: error.message } };
        }
        if (error instanceof ApiRequestError) {
          options.onRefusal?.(error, command.type);
          return { ok: false, error: { code: errorCode(error.status), message: error.message } };
        }
        return { ok: false, error: { code: "operation-failed", message: describeError(error) } };
      }
    },
  };
}
