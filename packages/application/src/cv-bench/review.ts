import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { RunSnapshot } from "@draft-loop/orchestrator";
import { createMemoryAccomplishmentLedgerStore } from "@draft-loop/storage/accomplishment-ledgers";

import { cvSelectionFillSetting } from "../cv-selection-fill.js";
import { createCandidateKnowledgeStoreService } from "../knowledge-base.js";
import { createLocalApplicationDriver } from "../local.js";
import {
  localStorageFactory,
  type StorageFactory,
  withStorageFactory,
} from "../local-storage-factory.js";
import { cvSelectionSetting } from "../run-cv-selection.js";
import { writingLoopSetting } from "../writing-loop/setting.js";
import { type BenchCase, type BenchJob, benchEvidence, benchJobPost } from "./case.js";
import { extractionAnswer } from "./extraction-answers.js";
import { type BenchAnswer, type BenchCall, benchModels } from "./model-calls.js";

/*
 * One full review through the real local driver: import the evidence, derive and review the
 * career profile, build the accomplishment list, review the job brief, then run the author and
 * critic rounds on Autopilot. Only the model answers are supplied.
 */

const silent = { write: () => undefined };
const createdAt = "2026-01-05T08:00:00.000Z";
const profileId = "bench-profile";
const store = { storeId: "bench-store", knowledgeBaseId: "bench-knowledge" };

/** The pipeline settings a review runs under, as a deployment would set them. */
export interface BenchSettings {
  readonly selection: boolean;
  readonly fill: boolean;
  /** The writing loop writes the CV instead of the drafting step (#4188). */
  readonly writingLoop: boolean;
}

export interface BenchReviewRequest {
  readonly benchCase: BenchCase;
  readonly job: BenchJob;
  readonly settings: BenchSettings;
  readonly maxRounds: number;
  /** The writer's and critic's answers; undefined leaves the call to the faultless extraction. */
  readonly answer: BenchAnswer;
}

export interface BenchReviewResult {
  readonly run: RunSnapshot;
  readonly calls: readonly BenchCall[];
  /** Times the app resumed a run that stopped on a failure it may retry. */
  readonly resumes: number;
}

const maximumResumes = 3;

/** The local history plus an accomplishment list store, which only the server has. */
function benchStorage(): StorageFactory {
  const accomplishmentLedgers = createMemoryAccomplishmentLedgerStore();
  return {
    ...localStorageFactory,
    open: async (root) =>
      Object.assign(await localStorageFactory.open(root), { accomplishmentLedgers }),
  };
}

/** Runs `action` with the deployment settings a review reads, then puts the old ones back. */
async function withSettings<Result>(settings: BenchSettings, action: () => Promise<Result>) {
  const wanted: Readonly<Record<string, boolean>> = {
    [cvSelectionSetting]: settings.selection,
    [cvSelectionFillSetting]: settings.fill,
    [writingLoopSetting]: settings.writingLoop,
  };
  const before = Object.keys(wanted).map((name) => [name, process.env[name]] as const);
  const set = (name: string, value: string | undefined) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  for (const [name, on] of Object.entries(wanted)) set(name, on ? "on" : undefined);
  try {
    return await action();
  } finally {
    for (const [name, value] of before) set(name, value);
  }
}

async function review(root: string, request: BenchReviewRequest): Promise<BenchReviewResult> {
  const { benchCase, job } = request;
  const models = benchModels(
    (call) => request.answer(call) ?? extractionAnswer(benchCase, job, call) ?? {},
  );
  const driver = createLocalApplicationDriver({
    providerClientFactories: models.factories,
    resolveCredential: async () => "bench-key-never-sent",
  });

  const evidence = benchEvidence(benchCase);
  const storeRoot = join(root, "knowledge");
  const candidatePath = join(root, "career.md");
  await mkdir(join(root, "evidence"));
  await writeFile(join(root, "evidence", "career.md"), evidence);
  await writeFile(candidatePath, evidence);
  await writeFile(join(root, "job.md"), benchJobPost(job));
  const ids = [store.storeId, store.knowledgeBaseId];
  let generated = 0;
  const knowledge = createCandidateKnowledgeStoreService({
    generateId: () => {
      generated += 1;
      return ids.shift() ?? `bench-id-${generated}`;
    },
    now: () => createdAt,
  });
  await knowledge.initializeStore({ storeRoot });
  await knowledge.importKnowledgeSourceFile({
    storeRoot,
    knowledgeBaseId: store.knowledgeBaseId,
    sourcePath: candidatePath,
  });
  await driver.initialize(
    {
      root,
      jobDescription: "job.md",
      sources: "evidence",
      authorCompany: "anthropic",
      authorModel: "claude-haiku-5-5",
      criticCompany: "openai",
      criticModel: "gpt-6-luna",
      maxRounds: request.maxRounds,
      autopilot: true,
    },
    silent,
  );
  await driver.configureKnowledgeSelection({ root, entries: [{ storeRoot, ...store }] }, silent);

  const derived = await driver.deriveCanonicalCandidateProfile({
    root,
    profileId,
    allowProviderData: true,
    createdAt,
  });
  let { version } = derived.profile;
  if (derived.profile.issues.length > 0) {
    const edited = await driver.editCanonicalCandidateProfile({
      root,
      profileId,
      expectedVersion: version,
      patch: { issues: [] },
      updatedAt: createdAt,
    });
    version = edited.profile.version;
  }
  const profile = await driver.reviewCanonicalCandidateProfile({
    root,
    profileId,
    expectedVersion: version,
    reviewedAt: createdAt,
  });
  await driver.buildAccomplishmentLedger?.({ root, profileId, allowProviderData: true });

  const briefId = "bench-brief";
  const drafted = await driver.createOpportunity({
    root,
    id: briefId,
    sources: [
      {
        id: "bench-posting",
        kind: "pasted-content",
        classification: "job-posting",
        content: benchJobPost(job),
      },
    ],
    allowProviderData: true,
  });
  const brief = await driver.reviewOpportunity({
    root,
    briefId,
    expectedVersion: drafted.brief.version,
  });

  let run = await driver.start(
    {
      root,
      allowProviderData: true,
      candidateProfile: { profileId, version: profile.profile.version },
      opportunityBrief: { briefId, version: brief.brief.version },
    },
    silent,
  );
  let resumes = 0;
  while (run.lastError?.retryable === true && resumes < maximumResumes) {
    resumes += 1;
    run = await driver.resume({ root, runId: run.runId, allowProviderData: true }, silent);
  }
  return { run, calls: models.calls, resumes };
}

export async function runBenchReview(request: BenchReviewRequest): Promise<BenchReviewResult> {
  const root = await mkdtemp(join(tmpdir(), "draft-loop-cv-bench-"));
  try {
    return await withSettings(request.settings, () =>
      withStorageFactory(benchStorage(), () => review(root, request)),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
