import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ApplicationIo, ApplicationService } from "@draft-loop/application";
import {
  ArtifactExportValidationError,
  renderArtifact,
  renderMarkdown,
} from "@draft-loop/rendering";
import type { PostgresTenancy } from "@draft-loop/storage-postgres";

export interface CvTestResult {
  readonly state: string;
  readonly costUsd: number;
  readonly error: string | null;
}

export interface CvTestRun {
  readonly service: ApplicationService;
  readonly storage: ReturnType<PostgresTenancy["forTenant"]>;
  readonly root: string;
  readonly out: string;
  readonly runId: string;
}

type DraftArtifact = Parameters<typeof renderMarkdown>[0];

/** One draft as text and as the printed pages, even when it could not be approved. */
async function writeDraft(path: string, artifact: DraftArtifact, io: ApplicationIo) {
  await writeFile(`${path}.md`, renderMarkdown(artifact));
  try {
    const { content } = renderArtifact(artifact, "pdf", {
      templateId: "modern",
      requiredSections: [],
      allowUnbackedClaims: true,
    });
    await writeFile(`${path}.pdf`, content);
  } catch (error) {
    if (!(error instanceof ArtifactExportValidationError)) throw error;
    const codes = [...new Set(error.issues.map((issue) => issue.code))].join(", ");
    io.write(`No PDF for draft ${artifact.version}: ${codes}.`);
  }
}

/** Writes what a reader or a script compares: every draft, each step and the run's outcome. */
export async function writeCvTestResult(run: CvTestRun, io: ApplicationIo): Promise<CvTestResult> {
  const { service, storage, root, out, runId } = run;
  const status = await service.status({ root, runId });
  if (status === undefined) throw new Error("The run was not saved.");
  const { artifact, findings } = status;
  if (artifact !== null) await writeDraft(join(out, "draft"), artifact, io);

  // A run's executions all point at its latest draft, so each round's comes from its snapshots.
  const drafts = new Set(
    (await storage.listRunSnapshots(runId)).flatMap(({ artifactId }) => artifactId ?? []),
  );
  if (artifact !== null) drafts.add(artifact.id);
  await mkdir(join(out, "drafts"), { recursive: true });
  // A set also visits what is added while it is walked: the versions each draft was revised from.
  for (const id of drafts) {
    const version = await storage.getArtifactVersion(id);
    if (version === undefined) continue;
    if (version.parentVersionId !== null) drafts.add(version.parentVersionId);
    const draft = version.payload as unknown as DraftArtifact;
    await writeDraft(join(out, "drafts", `v${draft.version}`), draft, io);
  }

  const rounds = new Map((await storage.listRounds(runId)).map(({ id, number }) => [id, number]));
  const steps = [...(await storage.listExecutions(runId))]
    .sort((left, right) => (left.completedAt ?? "").localeCompare(right.completedAt ?? ""))
    .map((execution) => ({
      round: rounds.get(execution.roundId) ?? null,
      step: execution.step,
      status: execution.status,
      error: execution.errorCode,
      model: execution.modelId,
      costUsd: execution.estimatedUsd,
      inputTokens: execution.inputTokens,
      outputTokens: execution.outputTokens,
      review: execution.step === "critic" ? execution.output : null,
    }));

  // Timings come from the spans: an execution record only keeps when its round started.
  const spans = (await storage.runSpans.listRun(runId)).map((span) => ({
    name: span.name,
    seconds:
      span.endedAt === null ? null : (Date.parse(span.endedAt) - Date.parse(span.startedAt)) / 1000,
    status: span.status,
    ...span.attributes,
  }));

  const record = await service.readRunRecord?.({ root, runId });
  if (record !== undefined)
    await writeFile(join(out, "record.json"), `${JSON.stringify(record, null, 2)}\n`);
  const context = await storage.getContextSnapshot(status.contextSnapshotId);
  const { modelConfiguration } = (context?.payload ?? {}) as { modelConfiguration?: unknown };
  const result = {
    state: status.state,
    costUsd: status.totalCostUsd,
    error: status.lastError?.code ?? null,
  };
  const models = modelConfiguration ?? null;
  await writeFile(
    join(out, "result.json"),
    `${JSON.stringify({ ...result, models, steps, spans, artifact, findings }, null, 2)}\n`,
  );
  return result;
}
