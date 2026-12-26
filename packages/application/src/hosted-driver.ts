import { saveAcceptedProfileChanges } from "./accepted-profile-changes.js";
import { extractApplicationBrief } from "./application-brief-extraction.js";
import { importApplicationBundle } from "./application-bundle-import.js";
import { recordApplicationJobPage, replaceApplicationJob } from "./application-job-page.js";
import { CliUserError } from "./cli-user-error.js";
import { previewRunExport } from "./export-preview.js";
import { withPresetModelProfiles } from "./hosted-default-model-profiles.js";
import type { ApplicationDriver } from "./index.js";
import { type KnowledgeStoreOpener, withKnowledgeStoreOpener } from "./knowledge-store-opener.js";
import { createLocalApplicationDriver, type LocalApplicationDriverOptions } from "./local.js";
import { type StorageFactory, withStorageFactory } from "./local-storage-factory.js";
import {
  assertRunExportable,
  hostedExportPath,
  listRunExports,
  readRunExportContent,
} from "./run-exports.js";
import { releaseRunPause } from "./run-pause-release.js";
import { assertReviewDecisionTarget, assertRunInWorkspace, readRunReview } from "./run-review.js";
import { noWorkspaceFiles, withWorkspaceFiles } from "./workspace-files.js";
import { type WorkspaceSettingsPort, withWorkspaceSettings } from "./workspace-settings.js";

export interface HostedApplicationDriverOptions {
  /** Where workspace settings live, such as Postgres. */
  readonly settings: WorkspaceSettingsPort;
  /**
   * Opens a workspace's history by its reference. The composition root owns the connection, so
   * the history it returns closes nothing that other calls still use.
   */
  readonly storage: StorageFactory;
  /** Opens the candidate knowledge stores a workspace's selection names. */
  readonly openKnowledgeStore: KnowledgeStoreOpener;
  /** Provider wiring, as the local driver takes it. */
  readonly local?: LocalApplicationDriverOptions;
}

/** The driver methods the hosted service offers so far; the rest refuse until an issue needs them. */
export const hostedDriverMethods = [
  "initialize",
  "readWorkspace",
  "reconfigureModels",
  "configureAutopilot",
  "configureRunBudget",
  "configureWritingPolicy",
  "getWritingPolicy",
  "listWritingPolicyVersions",
  "configureKnowledgeSelection",
  "createOpportunity",
  "getOpportunity",
  "listOpportunityVersions",
  "editOpportunity",
  "reviewOpportunity",
  "deriveCanonicalCandidateProfile",
  "getCanonicalCandidateProfile",
  "listCanonicalCandidateProfileVersions",
  "getCandidateProfileFreshness",
  "estimateCanonicalCandidateProfileDerivation",
  "buildAccomplishmentLedger",
  "editCanonicalCandidateProfile",
  "reviewCanonicalCandidateProfile",
  "createApplication",
  "listApplications",
  "getApplication",
  "renameApplication",
  "archiveApplication",
  "listApplicationFolders",
  "createApplicationFolder",
  "renameApplicationFolder",
  "deleteApplicationFolder",
  "moveApplication",
  "setApplicationModels",
  "setApplicationLanguage",
  "chooseApplicationRun",
  "begin",
  "start",
  "resume",
  "status",
  "readIndependentReview",
  "readRunInputs",
  "readRunRequirements",
  "readRunWritingPolicy",
  "readRunEvidenceMode",
  "previewEvidenceMode",
  "readRunAuthorInput",
  "readRunApplicationPlan",
  "readRunModels",
  "readRunListRows",
  "readRunRecord",
  "readRunCvSelection",
  "readRunEvidenceUsage",
  "readRunRequirementEvidence",
  "recordReviewDecision",
  "lifecycle",
  "export",
  "latestExportPath",
] as const satisfies readonly (keyof ApplicationDriver)[];

const offered: ReadonlySet<string> = new Set(hostedDriverMethods);

/**
 * The shared application driver over injected ports (ADR 0011, D15). A workspace is addressed by
 * an opaque reference that the API resolves; it is never a folder, so it must be an absolute
 * POSIX path such as `/tenants/<tenant>/workspaces/<id>`, which path resolution leaves unchanged.
 * Each call runs with the hosted settings, history, knowledge stores and no local files, so the
 * local driver's code serves it without touching the filesystem. This module never imports a
 * Postgres or Cloud Storage package; the apps wire those in.
 */
export function createHostedApplicationDriver(
  options: HostedApplicationDriverOptions,
): ApplicationDriver {
  const local = createLocalApplicationDriver(options.local);
  const inHostedContext = <Result>(action: () => Promise<Result>): Promise<Result> =>
    withWorkspaceSettings(options.settings, () =>
      withStorageFactory(options.storage, () =>
        withKnowledgeStoreOpener(options.openKnowledgeStore, () =>
          withWorkspaceFiles(noWorkspaceFiles, action),
        ),
      ),
    );
  const methods = Object.entries(local).map(([name, method]) => {
    if (typeof method !== "function") return [name, method];
    if (!offered.has(name)) {
      return [
        name,
        async () => {
          throw new CliUserError(`${name} is not available in the hosted service yet.`);
        },
      ];
    }
    return [
      name,
      (...parameters: readonly unknown[]) =>
        inHostedContext(() => Promise.resolve(method.apply(local, parameters))),
    ];
  });
  const driver = Object.fromEntries(methods) as ApplicationDriver;
  return Object.freeze({
    ...driver,
    // A run that names no profiles gets the preset of its workspace's models, so it never reaches
    // a provider without its profile's output budget and effort.
    begin: (command, io) =>
      inHostedContext(async () =>
        local.begin(await withPresetModelProfiles(command, local.readWorkspace), io),
      ),
    start: (command, io) =>
      inHostedContext(async () =>
        local.start(await withPresetModelProfiles(command, local.readWorkspace), io),
      ),
    // Lifecycle actions change a run's state only: their engine has no agents, so none reaches a
    // provider, and the run's next step, if any, is the worker's.
    lifecycle: (command, io) =>
      inHostedContext(async () => {
        if (command.runId !== undefined) await assertRunInWorkspace(command.root, command.runId);
        return local.lifecycle(command, io);
      }),
    releasePause: (command) => inHostedContext(() => releaseRunPause(command)),
    // The worker's extraction of a live brief, over the job text the application's record keeps.
    extractApplicationBrief: (command) =>
      inHostedContext(() => extractApplicationBrief(command, options.local)),
    // The text an approved job page gave, kept for that extraction so the page is fetched once.
    recordApplicationJobPage: (command) => inHostedContext(() => recordApplicationJobPage(command)),
    // A replaced job description, kept in the application's record as a new one's would be.
    replaceApplicationJob: (command) => inHostedContext(() => replaceApplicationJob(command)),
    // A hosted policy arrives as text: the server never reads a file the client names.
    configureWritingPolicy: (command, io) =>
      inHostedContext(async () => {
        if (command.sourcePath !== undefined)
          throw new CliUserError("A hosted writing policy comes as text, never a file path.");
        return local.configureWritingPolicy(command, io);
      }),
    // The service picks every export's path: a new one under the workspace, never the client's.
    // PDFs come from the built-in writer, since a server image carries no browser engine.
    export: (command, io) =>
      inHostedContext(async () => {
        if (command.runId === undefined || command.outputPath !== undefined)
          throw new CliUserError("A hosted export names its run and never an output path.");
        if (command.printPdf !== undefined)
          throw new CliUserError("A hosted export prints PDFs with the built-in writer.");
        await assertRunExportable({ root: command.root, runId: command.runId });
        return local.export(
          {
            ...command,
            outputPath: hostedExportPath(command.runId, command.format ?? "markdown"),
          },
          io,
        );
      }),
    listRunExports: (command) => inHostedContext(() => listRunExports(command)),
    readRunExport: (command) => inHostedContext(() => readRunExportContent(command)),
    previewExport: (command) => inHostedContext(() => previewRunExport(command)),
    recordReviewDecision: (command) =>
      inHostedContext(async () => {
        await assertReviewDecisionTarget(command);
        await local.recordReviewDecision(command);
      }),
    // Hosted-only reads, composed from the shared modules rather than the local driver.
    readRunReview: (command) => inHostedContext(() => readRunReview(command)),
    // Changes a person accepted on Career profile, with the source holding what was said.
    saveAcceptedProfileChanges: (command) =>
      inHostedContext(() => saveAcceptedProfileChanges(command)),
    // A desktop workspace's application, sent by the CLI's import (ADR 0011, D12).
    importApplicationBundle: (command) => inHostedContext(() => importApplicationBundle(command)),
  } satisfies ApplicationDriver);
}
