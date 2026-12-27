import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import {
  type ApplicationIo,
  type ApplicationService,
  createHostedKnowledgeIntake,
  type hostedKnowledgeSourceMediaTypes,
} from "@draft-loop/application";
import { getModelProfilePreset } from "@draft-loop/application/model-profile-catalog";
import { defaultModelProfileRegistry } from "@draft-loop/application/model-profiles";
import { renderMarkdown } from "@draft-loop/rendering";
import {
  hostedKnowledgeStoreReference,
  hostedWorkspaceReference,
  type PostgresTenancy,
} from "@draft-loop/storage-postgres";
import { openEmbeddedTenancy } from "@draft-loop/storage-postgres/embedded";

import { openTenantBlobs } from "./blob-backend.js";
import { tenantServices } from "./tenant-services.js";

/**
 * One CV run on this machine through the server's own code (#4285): the hosted driver, its Postgres
 * storage inside this process and files in the run's folder. No server, queue or account. Provider
 * keys come from the environment, as for any local run.
 */
export interface CvTestStart {
  /** The folder the run is kept in; it must not hold a run yet. */
  readonly out: string;
  /** The job description, a Markdown or text file. */
  readonly job: string;
  /** Evidence files, or folders searched for them. */
  readonly sources: readonly string[];
  readonly preset: string;
  readonly language: string;
  readonly maxRounds: number;
  readonly maxCostUsd: number;
  /** Scripted offline answers instead of providers, for free. */
  readonly fixture: boolean;
}

export interface CvTestResult {
  readonly state: string;
  readonly costUsd: number;
  readonly error: string | null;
}

const tenantId = "cv-test";
const workspaceId = "cv-test";
const root = hostedWorkspaceReference(tenantId, workspaceId);
const runFile = "run.json";

const mediaTypes: Readonly<Record<string, (typeof hostedKnowledgeSourceMediaTypes)[number]>> = {
  ".md": "text/markdown",
  ".txt": "text/plain",
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** Every evidence file the paths name, in a stable order. */
async function evidenceFiles(paths: readonly string[]): Promise<readonly string[]> {
  const files: string[] = [];
  for (const path of paths) {
    const entries = await readdir(path, { recursive: true, withFileTypes: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOTDIR") return undefined;
        throw error;
      },
    );
    if (entries === undefined) files.push(path);
    else {
      for (const entry of entries) {
        if (entry.isFile() && extname(entry.name).toLowerCase() in mediaTypes)
          files.push(join(entry.parentPath, entry.name));
      }
    }
  }
  return [...new Set(files)].sort();
}

async function withRun<Result>(
  out: string,
  work: (
    service: ApplicationService,
    parts: {
      readonly storage: ReturnType<PostgresTenancy["forTenant"]>;
      readonly blobs: ReturnType<ReturnType<typeof openTenantBlobs>["storageFor"]>;
    },
  ) => Promise<Result>,
): Promise<Result> {
  const tenancy = await openEmbeddedTenancy({ dataDir: join(out, "database") });
  try {
    const blobs = openTenantBlobs({ kind: "filesystem", root: join(out, "files") });
    const service = tenantServices({ tenancy, blobsFor: blobs.storageFor })(tenantId);
    return await work(service, {
      storage: tenancy.forTenant(tenantId),
      blobs: blobs.storageFor(tenantId),
    });
  } finally {
    await tenancy.close();
  }
}

/** Writes what a reader or a script compares: the draft, the run's record and its outcome. */
async function writeResult(
  service: ApplicationService,
  storage: ReturnType<PostgresTenancy["forTenant"]>,
  out: string,
  runId: string,
): Promise<CvTestResult> {
  const run = await service.status({ root, runId });
  if (run === undefined) throw new Error("The run was not saved.");
  if (run.artifact !== null) await writeFile(join(out, "draft.md"), renderMarkdown(run.artifact));
  const record = await service.readRunRecord?.({ root, runId });
  if (record !== undefined)
    await writeFile(join(out, "record.json"), `${JSON.stringify(record, null, 2)}\n`);
  const context = await storage.getContextSnapshot(run.contextSnapshotId);
  const result = {
    state: run.state,
    costUsd: run.totalCostUsd,
    error: run.lastError?.code ?? null,
  };
  const { modelConfiguration } = (context?.payload ?? {}) as { modelConfiguration?: unknown };
  const { artifact, findings } = run;
  await writeFile(
    join(out, "result.json"),
    `${JSON.stringify({ ...result, models: modelConfiguration ?? null, artifact, findings }, null, 2)}\n`,
  );
  return result;
}

/** Starts a run and drives it until it waits for a person, stops or fails. */
export async function startCvTest(start: CvTestStart, io: ApplicationIo): Promise<CvTestResult> {
  const { out } = start;
  const jobText = await readFile(start.job, "utf8");
  const files = await evidenceFiles(start.sources);
  if (files.length === 0) throw new Error("No PDF, Word, Markdown or text evidence file found.");
  const preset = getModelProfilePreset(start.preset);
  const author = defaultModelProfileRegistry.resolve(
    preset.author.id,
    preset.author.version,
    "author",
  );
  const critic = defaultModelProfileRegistry.resolve(
    preset.critic.id,
    preset.critic.version,
    "critic",
  );
  await mkdir(out, { recursive: true });
  if ((await readdir(out)).length > 0) throw new Error(`${out} is not empty.`);

  return withRun(out, async (service, { storage, blobs }) => {
    await service.initialize(
      {
        root,
        jobDescription: "job.md",
        sources: "sources",
        language: start.language,
        authorCompany: author.provider,
        authorModel: author.modelId,
        criticCompany: critic.provider,
        criticModel: critic.modelId,
        maxRounds: start.maxRounds,
        maxCostUsd: start.maxCostUsd,
        autopilot: true,
        fixtureMode: start.fixture,
      },
      io,
    );
    const intake = createHostedKnowledgeIntake({
      records: storage,
      blobs,
      storeId: "knowledge",
      locate: (versionId) => `tenants/${tenantId}/knowledge/${versionId}`,
    });
    const base = await intake.createKnowledgeBase({ displayName: "Career evidence" });
    for (const file of files) {
      await intake.addFileSource({
        knowledgeBaseId: base.id,
        displayName: basename(file),
        mediaType: mediaTypes[extname(file).toLowerCase()] ?? "text/plain",
        bytes: await readFile(file),
      });
    }
    await service.configureKnowledgeSelection(
      {
        root,
        entries: [
          {
            storeRoot: hostedKnowledgeStoreReference(tenantId, "knowledge"),
            storeId: "knowledge",
            knowledgeBaseId: base.id,
          },
        ],
      },
      io,
    );
    if (service.createApplication === undefined) throw new Error("Applications are unsupported.");
    const application = await service.createApplication({
      root,
      name: "CV test",
      jobSource: { kind: "pasted-text", text: jobText },
    });
    // The job post is read into requirements by the writer's model, as the server reads one, and
    // accepted as it stands, where a person would review it.
    const brief = await service.createOpportunity({
      root,
      applicationId: application.id,
      sources: [
        { id: "job", kind: "pasted-content", classification: "job-posting", content: jobText },
      ],
      allowProviderData: true,
    });
    const reviewed = await service.reviewOpportunity({
      root,
      briefId: brief.brief.id,
      expectedVersion: brief.brief.version,
    });
    const runId = `run-${randomUUID()}`;
    // Saved first, so a run that a provider error ends can be resumed.
    await writeFile(join(out, runFile), `${JSON.stringify({ runId })}\n`);
    await service
      .start(
        {
          root,
          runId,
          applicationId: application.id,
          opportunityBrief: { briefId: reviewed.brief.id, version: reviewed.brief.version },
          modelProfiles: { author: preset.author, critic: preset.critic },
          allowProviderData: true,
        },
        io,
      )
      .catch((error: unknown) => io.write(error instanceof Error ? error.message : String(error)));
    return writeResult(service, storage, out, runId);
  });
}

/** Continues a run that a provider error or the cost limit stopped, from its last saved step. */
export async function resumeCvTest(out: string, io: ApplicationIo): Promise<CvTestResult> {
  const { runId } = JSON.parse(await readFile(join(out, runFile), "utf8")) as { runId: string };
  return withRun(out, async (service, { storage }) => {
    await service.resume({ root, runId, allowProviderData: true }, io);
    return writeResult(service, storage, out, runId);
  });
}
