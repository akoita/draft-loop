import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import {
  applicationNameMaxLength,
  defaultApplicationId,
  deriveApplicationStatus,
  normalizeApplicationName,
} from "@draft-loop/domain/application";
import { isDocumentLanguage } from "@draft-loop/domain/document-language";
import {
  type Application,
  type ApplicationJobSource,
  type ApplicationModelProfiles,
  applicationIdSchema,
  applicationModelProfilesSchema,
  applicationPastedJobMaxLength,
  applicationSchema,
} from "@draft-loop/schemas/application";
import type {
  ApplicationBriefSummary,
  ApplicationExportSummary,
  ApplicationRunSummary,
  ApplicationStoragePort,
} from "@draft-loop/storage/application-store";
import { createApplicationFolderService, moveApplicationToFolder } from "./application-folders.js";
import { type ApplicationHistory, historyExists, openHistory } from "./application-history.js";
import {
  applicationLanguage,
  readApplicationLanguages,
  setApplicationLanguage,
  withApplicationLanguage,
} from "./application-language.js";
import { defaultApplicationName, suggestedApplicationName } from "./application-name.js";
import {
  type CandidateProfileFreshnessSelection,
  withCandidateProfileFreshness,
} from "./candidate-profile-freshness.js";
import {
  type ApplicationChosenRun,
  type ChooseApplicationRunCommand,
  chooseApplicationRun,
  clearChosenRunForNewRun,
  currentChosenRun,
} from "./chosen-run.js";
import { CliUserError } from "./cli-user-error.js";
import { compactWorkspaceHistory } from "./history-compaction.js";
import type { ApplicationDriver, CreateOpportunityCommand, StartRunCommand } from "./index.js";
import { applyModelProfileEffort } from "./model-profile-efforts.js";
import { defaultModelProfileRegistry, type ModelProfileRegistry } from "./model-profiles.js";
import {
  type ImportApplicationCommand,
  type ImportApplicationCounts,
  importApplicationFromWorkspace,
} from "./workspace-application-import.js";
import { workspaceFiles } from "./workspace-files.js";

const historyDirectory = ".draft-loop";
const maximumPastedJobCharacters = applicationPastedJobMaxLength;
const epoch = "1970-01-01T00:00:00.000Z";

/** An application with what it holds: its latest brief versions, runs and exports. */
export interface ApplicationView extends Application {
  readonly briefs: readonly ApplicationBriefSummary[];
  readonly runs: readonly ApplicationRunSummary[];
  readonly exports: readonly ApplicationExportSummary[];
  /** When the application was archived; null while it is on the main list. */
  readonly archivedAt: string | null;
  /**
   * False only for a default application the person has not named yet: its name is derived from
   * the workspace's job, so the desktop asks for one in the person's own terms.
   */
  readonly nameChosen: boolean;
  /** A name from the newest brief's role and employer, offered while the name is not chosen. */
  readonly suggestedName: string | null;
  /** The model pair this application uses instead of the workspace's; null uses the workspace's. */
  readonly modelProfiles: ApplicationModelProfiles | null;
  /** The run whose draft the person chose to approve and export; null uses the newest run. */
  readonly chosenRun: ApplicationChosenRun | null;
  /** True for a default application whose workspace has no job text, such as a new hosted one. */
  readonly jobMissing?: boolean;
  /** The folder the application sits in on Home; null for "No folder". */
  readonly folderId: string | null;
  /** The language its documents are written in instead of the workspace's; null uses that. */
  readonly language: string | null;
}

/** An application created by importing another workspace, with what the import copied. */
export interface ImportedApplicationView {
  readonly application: ApplicationView;
  readonly counts: ImportApplicationCounts;
}

export type ApplicationJobSourceInput =
  | { readonly kind: "pasted-text"; readonly text: string }
  | { readonly kind: "approved-url"; readonly url: string; readonly approved: boolean }
  | { readonly kind: "local-file"; readonly path: string };

export interface CreateApplicationCommand {
  readonly root: string;
  readonly name: string;
  readonly jobSource: ApplicationJobSourceInput;
  readonly id?: string;
  readonly createdAt?: string;
  /** The language its documents are written in; absent uses the workspace's. */
  readonly language?: string;
}

export interface ListApplicationsCommand {
  readonly root: string;
}

export interface GetApplicationCommand {
  readonly root: string;
  readonly applicationId: string;
}

export interface ArchiveApplicationCommand {
  readonly root: string;
  readonly applicationId: string;
  /** True archives the application, false restores it to the main list. */
  readonly archived: boolean;
}

export interface RenameApplicationCommand {
  readonly root: string;
  readonly applicationId: string;
  /** The new name; keeping the current one records it as chosen. */
  readonly name: string;
}

export interface DeleteApplicationCommand {
  readonly root: string;
  readonly applicationId: string;
}

export interface SetApplicationModelsCommand {
  readonly root: string;
  readonly applicationId: string;
  /** The pair for this application's new runs, or null to use the workspace's pair again. */
  readonly modelProfiles: ApplicationModelProfiles | null;
}

export interface SetApplicationLanguageCommand {
  readonly root: string;
  readonly applicationId: string;
  /** The language for this application's new runs, or null to use the workspace's again. */
  readonly language: string | null;
}

export interface WorkspaceApplicationService {
  readonly create: (command: CreateApplicationCommand) => Promise<ApplicationView>;
  /** The default application first, then created applications, oldest first. */
  readonly list: (command: ListApplicationsCommand) => Promise<readonly ApplicationView[]>;
  readonly get: (command: GetApplicationCommand) => Promise<ApplicationView | undefined>;
  /** Archives or restores any application, including the default one; resolves with it. */
  readonly archive: (command: ArchiveApplicationCommand) => Promise<ApplicationView>;
  /** Renames any application, including the default one; resolves with it. */
  readonly rename: (command: RenameApplicationCommand) => Promise<ApplicationView>;
  /**
   * Deletes a created application that holds no run, brief or export, with its stored job text.
   * The default application and applications with history can only be archived.
   */
  readonly delete: (command: DeleteApplicationCommand) => Promise<void>;
  /** Sets or clears the model pair a created application's new runs use; resolves with it. */
  readonly setModels: (command: SetApplicationModelsCommand) => Promise<ApplicationView>;
  readonly setLanguage: (command: SetApplicationLanguageCommand) => Promise<ApplicationView>;
  /**
   * Uses one of the application's runs for approval and export, with an optional reason, and
   * records the choice in the audit trail; resolves with the application. No run is deleted.
   */
  readonly chooseRun: (
    command: ChooseApplicationRunCommand,
    hasArtifact: (runId: string) => Promise<boolean>,
  ) => Promise<ApplicationView>;
  /** Clears the application's chosen run because `newRunId` was started for it. */
  readonly clearChosenRunForNewRun: (
    root: string,
    applicationId: string,
    newRunId: string,
  ) => Promise<void>;
}

export interface WorkspaceApplicationDependencies {
  readonly readWorkspace: (root: string) => Promise<{
    readonly id: string;
    readonly jobDescriptionPath: string;
    /** Lets the home services compare the profile with the career evidence. */
    readonly candidateKnowledgeSelection?: CandidateProfileFreshnessSelection;
  }>;
  readonly now?: () => string;
  /** Resolves an application's model pair; the built-in profiles by default. */
  readonly modelProfileRegistry?: ModelProfileRegistry;
}

interface WorkspaceIdentity {
  readonly id: string;
  readonly jobDescriptionPath: string;
}

function latestTimestamp(values: readonly string[]): string {
  return values.reduce((latest, value) =>
    Date.parse(value) > Date.parse(latest) ? value : latest,
  );
}

async function readJobText(path: string, label: string): Promise<string> {
  let details: Awaited<ReturnType<typeof stat>>;
  try {
    details = await stat(path);
  } catch {
    throw new CliUserError(`${label} does not exist: ${path}`);
  }
  if (!details.isFile()) throw new CliUserError(`${label} is not a file: ${path}`);
  const text = (await readFile(path, "utf8")).trim();
  if (text === "") throw new CliUserError(`${label} is empty: ${path}`);
  return text;
}

async function describeApplication(
  applications: ApplicationStoragePort,
  workspaceId: string,
  base: Omit<Application, "status" | "updatedAt"> & { readonly updatedAt: string },
  naming: Pick<ApplicationView, "nameChosen" | "suggestedName"> = {
    nameChosen: true,
    suggestedName: null,
  },
): Promise<ApplicationView> {
  const archivedAt = (await applications.listArchived(workspaceId)).get(base.id) ?? null;
  const folderId = (await applications.listFolderPlacements(workspaceId)).get(base.id) ?? null;
  const modelProfiles = base.isDefault
    ? null
    : ((await applications.getModelProfiles(workspaceId, base.id)) ?? null);
  const [briefs, runs, exports, storedChoice] = await Promise.all([
    applications.listBriefs(workspaceId, base.id),
    applications.listRuns(workspaceId, base.id),
    applications.listExports(workspaceId, base.id),
    applications.getChosenRun(workspaceId, base.id),
  ]);
  const status = deriveApplicationStatus(
    runs,
    exports.some((item) => item.status === "completed"),
  );
  const updatedAt = latestTimestamp([
    base.updatedAt,
    ...runs.map((run) => run.updatedAt),
    ...briefs.map((brief) => brief.createdAt),
    ...exports.map((item) => item.createdAt),
  ]);
  return {
    ...applicationSchema.parse({ ...base, updatedAt, status }),
    briefs,
    runs,
    exports,
    archivedAt,
    folderId,
    modelProfiles,
    language: null,
    chosenRun: currentChosenRun(
      storedChoice,
      runs.map((run) => run.id),
    ),
    ...naming,
  };
}

/** The newest brief's role and employer as a name, unless it is the name already shown. */
async function suggestFromBriefs(
  storage: ApplicationHistory,
  workspaceId: string,
  currentName: string,
): Promise<string | null> {
  const briefs = await storage.applications.listBriefs(workspaceId, defaultApplicationId);
  const newest = [...briefs].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  if (newest === undefined) return null;
  const record = await storage.getLatestOpportunityBrief(workspaceId, newest.briefId);
  const name = suggestedApplicationName(
    record?.brief.role?.value,
    record?.brief.employer?.value,
    record?.brief.location?.value,
  );
  return name === undefined || name === currentName ? null : name;
}

/**
 * Reads a workspace as one default application built from its configured job description. Nothing
 * is written: the runs, briefs and exports it holds are the ones with no application binding.
 */
async function describeDefaultApplication(
  root: string,
  workspace: WorkspaceIdentity,
  storage: ApplicationHistory | undefined,
): Promise<ApplicationView> {
  const jobPath = isAbsolute(workspace.jobDescriptionPath)
    ? workspace.jobDescriptionPath
    : resolve(root, workspace.jobDescriptionPath);
  const jobText = await readFile(jobPath, "utf8").catch(() => undefined);
  const jobMissing = (jobText ?? "").trim() === "";
  const jobTime = await stat(jobPath)
    .then((details) => details.birthtime.toISOString())
    .catch(() => undefined);
  const createdAt =
    (storage === undefined ? undefined : (await storage.getWorkspace(workspace.id))?.createdAt) ??
    jobTime ??
    epoch;
  const chosenName =
    storage === undefined
      ? undefined
      : await storage.applications.getDefaultApplicationName(workspace.id);
  const base = {
    schemaVersion: 1 as const,
    id: defaultApplicationId,
    name: chosenName ?? defaultApplicationName(jobText),
    jobSource: { kind: "local-file", path: workspace.jobDescriptionPath } as const,
    createdAt,
    updatedAt: createdAt,
    isDefault: true,
  };
  if (storage === undefined) {
    return {
      ...applicationSchema.parse({ ...base, status: "collecting" }),
      briefs: [],
      runs: [],
      exports: [],
      archivedAt: null,
      folderId: null,
      modelProfiles: null,
      language: null,
      chosenRun: null,
      nameChosen: false,
      suggestedName: null,
      jobMissing,
    };
  }
  return {
    ...(await describeApplication(storage.applications, workspace.id, base, {
      nameChosen: chosenName !== undefined,
      suggestedName:
        chosenName === undefined ? await suggestFromBriefs(storage, workspace.id, base.name) : null,
    })),
    jobMissing,
  };
}

async function describeStoredApplication(
  storage: ApplicationHistory,
  workspaceId: string,
  applicationId: string,
): Promise<ApplicationView | undefined> {
  const record = await storage.applications.getApplication(workspaceId, applicationId);
  if (record === undefined) return undefined;
  return describeApplication(storage.applications, workspaceId, {
    schemaVersion: 1,
    id: record.id,
    name: record.name,
    jobSource: record.jobSource,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    isDefault: false,
  });
}

export async function persistJobSource(
  root: string,
  id: string,
  input: ApplicationJobSourceInput,
): Promise<{ readonly jobSource: ApplicationJobSource; readonly storedFile?: string }> {
  if (input.kind === "approved-url") {
    if (input.approved !== true) {
      throw new CliUserError("A job URL needs explicit approval before it is used.");
    }
    try {
      const url = new URL(input.url);
      if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("scheme");
    } catch {
      throw new CliUserError("The job URL must be an http or https address.");
    }
    return { jobSource: { kind: "approved-url", url: input.url, approved: true } };
  }
  if (input.kind === "local-file") {
    const path = isAbsolute(input.path) ? input.path : resolve(root, input.path);
    await readJobText(path, "Job description");
    return { jobSource: { kind: "local-file", path } };
  }
  const text = input.text.trim();
  if (text === "") throw new CliUserError("The pasted job description is empty.");
  if (text.length > maximumPastedJobCharacters) {
    throw new CliUserError("The pasted job description is too long.");
  }
  if (!workspaceFiles().keepsFiles) return { jobSource: { kind: "stored-text", text } };
  const storedPath = join(historyDirectory, "applications", id, "job.md");
  const absolute = join(root, storedPath);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, `${text}\n`, { encoding: "utf8", flag: "wx" });
  return { jobSource: { kind: "pasted-text", storedPath }, storedFile: absolute };
}

/**
 * Checks an application's model pair: registered author and critic profiles from two different
 * companies, as the workspace's own pairing requires without a written override.
 */
function validatedModelProfiles(
  value: ApplicationModelProfiles,
  registry: ModelProfileRegistry,
): ApplicationModelProfiles {
  const parsed = applicationModelProfilesSchema.safeParse(value);
  if (!parsed.success) throw new CliUserError("The model pair is not a valid profile pair.");
  const providers = (["author", "critic"] as const).map((role) => {
    const reference = parsed.data[role];
    let profile: ReturnType<ModelProfileRegistry["resolve"]>;
    try {
      profile = registry.resolve(reference.id, reference.version, role);
    } catch {
      throw new CliUserError(
        `The ${role} profile ${reference.id}@${reference.version} is not a registered ${role} profile.`,
      );
    }
    if (applyModelProfileEffort(profile, reference.effort) === undefined) {
      throw new CliUserError(
        `The ${role} profile ${reference.id}@${reference.version} does not allow the reasoning level ${reference.effort}.`,
      );
    }
    return profile.provider;
  });
  if (providers[0] === providers[1]) {
    throw new CliUserError(
      "An application's author and critic must come from different companies.",
    );
  }
  return parsed.data;
}

/** Application records for a workspace; the workspace itself stays the candidate's home. */
export function createWorkspaceApplicationService(
  dependencies: WorkspaceApplicationDependencies,
): WorkspaceApplicationService {
  const clock = dependencies.now ?? (() => new Date().toISOString());
  const list: WorkspaceApplicationService["list"] = async ({ root: rootInput }) => {
    const root = resolve(rootInput);
    const workspace = await dependencies.readWorkspace(root);
    if (!(await historyExists(root))) {
      return [await describeDefaultApplication(root, workspace, undefined)];
    }
    const storage = await openHistory(root);
    try {
      const stored = await storage.applications.listApplications(workspace.id);
      const languages = await readApplicationLanguages(root);
      const views = [await describeDefaultApplication(root, workspace, storage)];
      for (const record of stored) {
        const view = await describeStoredApplication(storage, workspace.id, record.id);
        if (view !== undefined) {
          views.push({ ...view, language: applicationLanguage(languages, view.id) });
        }
      }
      return views;
    } finally {
      await storage.close();
    }
  };
  const get: WorkspaceApplicationService["get"] = async ({ root: rootInput, applicationId }) => {
    const root = resolve(rootInput);
    if (applicationId === defaultApplicationId) {
      return (await list({ root }))[0];
    }
    const workspace = await dependencies.readWorkspace(root);
    if (!(await historyExists(root))) return undefined;
    const storage = await openHistory(root);
    try {
      const view = await describeStoredApplication(storage, workspace.id, applicationId);
      if (view === undefined) return undefined;
      const languages = await readApplicationLanguages(root);
      return { ...view, language: applicationLanguage(languages, view.id) };
    } finally {
      await storage.close();
    }
  };
  return {
    list,
    get,
    clearChosenRunForNewRun: async (rootInput, applicationId, newRunId) => {
      const root = resolve(rootInput);
      if (!(await historyExists(root))) return;
      const workspace = await dependencies.readWorkspace(root);
      const storage = await openHistory(root);
      try {
        await clearChosenRunForNewRun(storage, workspace.id, applicationId, newRunId, clock);
      } finally {
        await storage.close();
      }
    },
    chooseRun: async (command, hasArtifact) => {
      const root = resolve(command.root);
      const application = await get({ root, applicationId: command.applicationId });
      if (application === undefined) {
        throw new CliUserError(`Application ${command.applicationId} was not found.`);
      }
      const workspace = await dependencies.readWorkspace(root);
      const storage = await openHistory(root);
      try {
        await chooseApplicationRun(command, {
          storage,
          workspaceId: workspace.id,
          runIds: application.runs.map((run) => run.id),
          hasArtifact,
          now: clock,
        });
      } finally {
        await storage.close();
      }
      const view = await get({ root, applicationId: command.applicationId });
      if (view === undefined) throw new CliUserError("The application could not be read back.");
      return view;
    },
    setModels: async ({ root: rootInput, applicationId, modelProfiles }) => {
      const root = resolve(rootInput);
      if (applicationId === defaultApplicationId) {
        throw new CliUserError(
          "The default application uses the workspace's models. Change the workspace's models instead.",
        );
      }
      const pair =
        modelProfiles === null
          ? null
          : validatedModelProfiles(
              modelProfiles,
              dependencies.modelProfileRegistry ?? defaultModelProfileRegistry,
            );
      if ((await get({ root, applicationId })) === undefined) {
        throw new CliUserError(`Application ${applicationId} was not found.`);
      }
      const workspace = await dependencies.readWorkspace(root);
      const storage = await openHistory(root);
      try {
        await storage.applications.setModelProfiles(workspace.id, applicationId, pair, clock());
      } finally {
        await storage.close();
      }
      const view = await get({ root, applicationId });
      if (view === undefined) throw new CliUserError("The application could not be read back.");
      return view;
    },
    archive: async ({ root: rootInput, applicationId, archived }) => {
      const root = resolve(rootInput);
      if ((await get({ root, applicationId })) === undefined) {
        throw new CliUserError(`Application ${applicationId} was not found.`);
      }
      const workspace = await dependencies.readWorkspace(root);
      const storage = await openHistory(root);
      try {
        await storage.applications.setArchived(
          workspace.id,
          applicationId,
          archived ? clock() : null,
        );
      } finally {
        await storage.close();
      }
      const view = await get({ root, applicationId });
      if (view === undefined) throw new CliUserError("The application could not be read back.");
      return view;
    },
    rename: async ({ root: rootInput, applicationId, name: nameInput }) => {
      const root = resolve(rootInput);
      let name: string;
      try {
        name = normalizeApplicationName(nameInput);
      } catch {
        throw new CliUserError(
          `The application name must be between 1 and ${applicationNameMaxLength} characters.`,
        );
      }
      if ((await get({ root, applicationId })) === undefined) {
        throw new CliUserError(`Application ${applicationId} was not found.`);
      }
      const workspace = await dependencies.readWorkspace(root);
      const storage = await openHistory(root);
      try {
        await storage.applications.renameApplication(workspace.id, applicationId, name, clock());
      } finally {
        await storage.close();
      }
      const view = await get({ root, applicationId });
      if (view === undefined) throw new CliUserError("The application could not be read back.");
      return view;
    },
    setLanguage: async ({ root: rootInput, applicationId, language }) => {
      const root = resolve(rootInput);
      if (
        applicationId !== defaultApplicationId &&
        (await get({ root, applicationId })) === undefined
      ) {
        throw new CliUserError(`Application ${applicationId} was not found.`);
      }
      await setApplicationLanguage(root, applicationId, language);
      const view = await get({ root, applicationId });
      if (view === undefined) throw new CliUserError("The application could not be read back.");
      return view;
    },
    delete: async ({ root: rootInput, applicationId }) => {
      const root = resolve(rootInput);
      if (applicationId === defaultApplicationId) {
        throw new CliUserError(
          "The default application is the workspace's own job. Archive it instead.",
        );
      }
      const view = await get({ root, applicationId });
      if (view === undefined) {
        throw new CliUserError(`Application ${applicationId} was not found.`);
      }
      if (view.runs.length > 0 || view.briefs.length > 0 || view.exports.length > 0) {
        throw new CliUserError(
          "This application has runs, briefs or exports, so it can only be archived.",
        );
      }
      const workspace = await dependencies.readWorkspace(root);
      const storage = await openHistory(root);
      try {
        await storage.applications.deleteApplication(workspace.id, applicationId);
      } finally {
        await storage.close();
      }
      // Pasted job text is the only file an application owns; a local file is only referenced.
      if (view.jobSource.kind === "pasted-text") {
        await rm(join(root, historyDirectory, "applications", applicationId), {
          recursive: true,
          force: true,
        });
      }
    },
    create: async (command) => {
      const root = resolve(command.root);
      const workspace = await dependencies.readWorkspace(root);
      let name: string;
      try {
        name = normalizeApplicationName(command.name);
      } catch {
        throw new CliUserError(
          `The application name must be between 1 and ${applicationNameMaxLength} characters.`,
        );
      }
      const id = command.id ?? `app-${randomUUID().replaceAll("-", "").slice(0, 12)}`;
      if (id === defaultApplicationId || !applicationIdSchema.safeParse(id).success) {
        throw new CliUserError("The application id is reserved or not a safe identifier.");
      }
      if (command.language !== undefined && !isDocumentLanguage(command.language)) {
        throw new CliUserError(
          `${command.language} is not a language Redakloop can write documents in.`,
        );
      }
      const createdAt = command.createdAt ?? clock();
      const storage = await openHistory(root);
      let storedFile: string | undefined;
      try {
        if ((await storage.applications.getApplication(workspace.id, id)) !== undefined) {
          throw new CliUserError(`Application ${id} already exists.`);
        }
        const persisted = await persistJobSource(root, id, command.jobSource);
        storedFile = persisted.storedFile;
        if ((await storage.getWorkspace(workspace.id)) === undefined) {
          await storage.saveWorkspace({
            id: workspace.id,
            state: "collecting",
            createdAt,
            updatedAt: createdAt,
          });
        }
        await storage.applications.insertApplication({
          workspaceId: workspace.id,
          id,
          name,
          jobSource: persisted.jobSource,
          createdAt,
        });
        storedFile = undefined;
        if (command.language !== undefined) {
          await setApplicationLanguage(root, id, command.language);
        }
        const view = await describeStoredApplication(storage, workspace.id, id);
        if (view === undefined) throw new CliUserError("The application could not be read back.");
        return { ...view, language: command.language ?? null };
      } catch (error) {
        if (storedFile !== undefined)
          await rm(dirname(storedFile), { recursive: true, force: true });
        throw error;
      } finally {
        await storage.close();
      }
    },
  };
}

/** How one run relates to its application: which job text it reads and where it is bound. */
export interface RunApplication {
  /** Absent for the default application, which is never bound. */
  readonly applicationId?: string;
  /** The workspace configuration with this application's job description and language. */
  readonly withJob: <
    Config extends { readonly jobDescriptionPath: string; readonly language: string },
  >(
    config: Config,
  ) => Config;
  readonly bind: (
    storage: { readonly applications: ApplicationStoragePort },
    workspaceId: string,
    runId: string,
  ) => Promise<void>;
}

const defaultRunApplication: RunApplication = {
  withJob: (config) => config,
  bind: async () => undefined,
};

/**
 * Chooses the application a new run belongs to. No `applicationId` means the default application,
 * so existing callers behave exactly as before. A brief bound to another application is refused.
 */
export async function resolveRunApplication(
  root: string,
  workspace: WorkspaceIdentity,
  options: {
    readonly applicationId?: string | undefined;
    readonly opportunityBrief?: { readonly briefId: string } | undefined;
  },
): Promise<RunApplication> {
  const requested = options.applicationId ?? defaultApplicationId;
  if (requested === defaultApplicationId && options.opportunityBrief === undefined) {
    return defaultRunApplication;
  }
  const storage = await openHistory(root);
  try {
    if (options.opportunityBrief !== undefined) {
      const owner = await storage.applications.applicationIdForBrief(
        workspace.id,
        options.opportunityBrief.briefId,
      );
      if (owner !== requested) {
        throw new CliUserError(
          "The selected opportunity brief belongs to a different application.",
        );
      }
    }
    if (requested === defaultApplicationId) return defaultRunApplication;
    const record = await storage.applications.getApplication(workspace.id, requested);
    if (record === undefined) throw new CliUserError(`Application ${requested} was not found.`);
    const source = record.jobSource;
    if (source.kind === "approved-url" && options.opportunityBrief === undefined) {
      throw new CliUserError(
        "This application's job comes from a URL. Create and review an opportunity brief, then start with it.",
      );
    }
    const jobDescriptionPath =
      source.kind === "pasted-text"
        ? source.storedPath
        : source.kind === "local-file"
          ? source.path
          : undefined;
    const language = applicationLanguage(await readApplicationLanguages(root), requested);
    return {
      applicationId: requested,
      withJob: (config) =>
        withApplicationLanguage(
          jobDescriptionPath === undefined ? config : { ...config, jobDescriptionPath },
          language,
        ),
      bind: async (target, workspaceId, runId) =>
        target.applications.bindRun({
          workspaceId,
          applicationId: requested,
          runId,
          createdAt: new Date().toISOString(),
        }),
    };
  } finally {
    storage.close();
  }
}

/**
 * Adds the application methods and the profile freshness read to a driver, and binds a created
 * opportunity brief to its application. Other driver methods pass through unchanged.
 */
export function withWorkspaceApplications(
  driver: ApplicationDriver,
  dependencies: WorkspaceApplicationDependencies,
): ApplicationDriver {
  const service = createWorkspaceApplicationService(dependencies);
  const folders = createApplicationFolderService(dependencies);
  /** A run of an application with its own pair uses that pair, whatever the caller named. */
  const withApplicationModels = async (command: StartRunCommand): Promise<StartRunCommand> => {
    const { applicationId } = command;
    if (applicationId === undefined || applicationId === defaultApplicationId) return command;
    const application = await service.get({ root: command.root, applicationId });
    if (application === undefined || application.modelProfiles === null) return command;
    return { ...command, modelProfiles: application.modelProfiles };
  };
  const clearChoiceFor = async <Snapshot extends { readonly runId: string }>(
    command: StartRunCommand,
    snapshot: Snapshot,
  ): Promise<Snapshot> => {
    await service.clearChosenRunForNewRun(
      command.root,
      command.applicationId ?? defaultApplicationId,
      snapshot.runId,
    );
    return snapshot;
  };
  const withApplications: ApplicationDriver = {
    ...driver,
    // A started run becomes the application's active run and clears any chosen run.
    begin: async (command, io) =>
      clearChoiceFor(command, await driver.begin(await withApplicationModels(command), io)),
    start: async (command, io) =>
      clearChoiceFor(command, await driver.start(await withApplicationModels(command), io)),
    setApplicationModels: async (command) => service.setModels(command),
    setApplicationLanguage: async (command) => service.setLanguage(command),
    chooseApplicationRun: async (command) =>
      service.chooseRun(command, async (runId) => {
        const snapshot = await driver.status({ root: command.root, runId });
        return snapshot !== undefined && snapshot.artifact !== null;
      }),
    compactHistory: async (command) => compactWorkspaceHistory(command, dependencies),
    createApplication: async (command) => service.create(command),
    listApplications: async (command) => service.list(command),
    getApplication: async (command) => service.get(command),
    archiveApplication: async (command) => service.archive(command),
    renameApplication: async (command) => service.rename(command),
    deleteApplication: async (command) => service.delete(command),
    listApplicationFolders: async (command) => folders.listFolders(command),
    createApplicationFolder: async (command) => folders.createFolder(command),
    renameApplicationFolder: async (command) => folders.renameFolder(command),
    deleteApplicationFolder: async (command) => folders.deleteFolder(command),
    moveApplication: async (command) =>
      moveApplicationToFolder(dependencies, (query) => service.get(query), command),
    importApplication: async (command: ImportApplicationCommand) => {
      const imported = await importApplicationFromWorkspace(command, dependencies);
      const application = await service.get({
        root: command.root,
        applicationId: imported.applicationId,
      });
      if (application === undefined)
        throw new CliUserError("The application could not be read back.");
      return { application, counts: imported.counts };
    },
    createOpportunity: async (command: CreateOpportunityCommand) => {
      const { applicationId } = command;
      if (applicationId === undefined || applicationId === defaultApplicationId) {
        return driver.createOpportunity(command);
      }
      if ((await service.get({ root: command.root, applicationId })) === undefined) {
        throw new CliUserError(`Application ${applicationId} was not found.`);
      }
      const record = await driver.createOpportunity(command);
      const workspace = await dependencies.readWorkspace(resolve(command.root));
      const storage = await openHistory(resolve(command.root));
      try {
        await storage.applications.bindBrief({
          workspaceId: workspace.id,
          applicationId,
          briefId: record.brief.id,
          createdAt: new Date().toISOString(),
        });
      } finally {
        await storage.close();
      }
      return record;
    },
  };
  return withCandidateProfileFreshness(withApplications, dependencies);
}
