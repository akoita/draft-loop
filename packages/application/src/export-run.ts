import { join, resolve } from "node:path";

import {
  createOrchestrationEngine,
  createStorageRunStore,
  hasCompletedIndependentCritique,
  type RunSnapshot,
} from "@draft-loop/orchestrator";
import {
  ArtifactExportValidationError,
  builtInRenderingTemplates,
  extensionForFormat,
  getRenderingTemplate,
  type OutputFormat,
  type PdfPrinter,
  type RenderedDocument,
  type RenderOptions,
  renderArtifact,
  renderedPrintedPdf,
  renderPrintHtml,
} from "@draft-loop/rendering";
import type { DraftArtifact } from "@draft-loop/schemas";
import type { BlobStoragePort, ClosableStoragePort, RunHistoryStorage } from "@draft-loop/storage";

import { CliUserError } from "./cli-user-error.js";
import {
  defaultExportTemplateId,
  exportLengthWarningLine,
  exportPlaceholderWarningLine,
  parseExportFormat,
  readRunPageTarget,
} from "./export-document.js";
import {
  assertExportRenderingQa,
  assertPrintedPdfRenderingQa,
  type ExportRenderingQaResult,
  exportTemplateRecord,
} from "./export-qa.js";
import { exactApprovedArtifactFailure } from "./export-readiness.js";
import { exportRecordId } from "./export-record.js";
import type { ApplicationIo } from "./index.js";
import type { WorkspaceConfig } from "./local.js";
import { noopAgents } from "./noop-agents.js";
import { timestamp } from "./response-execution.js";
import { runNotFound } from "./run-action-error.js";

export interface ExportRunDependencies {
  readonly readWorkspace: (root: string) => Promise<WorkspaceConfig>;
  readonly openStorage: (root: string) => Promise<RunHistoryStorage & ClosableStoragePort>;
  /** Where the rendered document is written, at the export path. */
  readonly exportBlobs: BlobStoragePort;
}

export interface ExportRunOptions {
  /** A built-in rendering template id (#1330); when omitted, the run's page target picks it (#1364). */
  readonly templateId?: string | undefined;
  /**
   * Prints a PDF through a browser engine (#1362). The desktop passes one; without it a PDF is
   * drawn by the built-in writer, as the CLI does.
   */
  readonly printPdf?: PdfPrinter | undefined;
}

/** The user-facing error for a template id that is not a built-in template. */
function assertKnownTemplate(templateId: string | undefined): void {
  if (templateId === undefined) return;
  try {
    getRenderingTemplate(templateId);
  } catch {
    const ids = Object.keys(builtInRenderingTemplates);
    const known = `${ids.slice(0, -1).join(", ")} or ${ids.at(-1)}`;
    throw new CliUserError(`Unknown template: ${templateId}. Use ${known}.`);
  }
}

/**
 * Render and check an export. A PDF goes through the printer when there is one; otherwise, and for
 * every other format, the built-in renderer draws it. Either way QA fails closed before any write.
 */
async function renderChecked(
  artifact: DraftArtifact,
  format: OutputFormat,
  renderOptions: RenderOptions,
  printPdf: PdfPrinter | undefined,
): Promise<{ readonly rendered: RenderedDocument; readonly qa: ExportRenderingQaResult }> {
  if (format === "pdf" && printPdf !== undefined) {
    const printed = await printPdf(
      renderPrintHtml(artifact, { templateId: renderOptions.templateId }),
    );
    const rendered = renderedPrintedPdf(artifact, printed.pdf, renderOptions);
    return { rendered, qa: assertPrintedPdfRenderingQa(artifact, rendered, printed) };
  }
  try {
    const rendered = renderArtifact(artifact, format, renderOptions);
    return { rendered, qa: assertExportRenderingQa(artifact, rendered) };
  } catch (error) {
    // A draft the renderer refuses is a refusal the person can act on, not a server failure.
    // Only the issue codes are named: an issue's message can quote the draft.
    if (error instanceof ArtifactExportValidationError)
      throw new CliUserError(
        `The approved draft cannot be exported (${[
          ...new Set(error.issues.map((issue) => issue.code)),
        ].join(", ")}).`,
      );
    throw error;
  }
}

/** What `readExportReadyRun` hands a caller about to render an approved run. */
interface ExportReadyRun {
  readonly runId: string;
  readonly format: OutputFormat;
  readonly snapshot: RunSnapshot;
  readonly artifact: DraftArtifact;
  readonly renderOptions: RenderOptions;
}

/**
 * Checks that a run may be exported and settles how it renders: its approved artifact, the format
 * and the render options with the chosen or page-target template. Export and preview share it, so
 * a preview shows exactly what an export of the same choices would save.
 */
async function readExportReadyRun(
  config: WorkspaceConfig,
  storage: RunHistoryStorage,
  runIdInput: string | undefined,
  formatInput: string,
  templateId: string | undefined,
): Promise<ExportReadyRun> {
  const runId = runIdInput ?? config.latestRunId;
  if (runId === undefined) throw new CliUserError("No run is configured. Start a run first.");
  assertKnownTemplate(templateId);
  const snapshot = await createStorageRunStore(storage).loadRun(runId);
  if (snapshot === undefined) throw runNotFound(runId);
  if (snapshot.state !== "approved" && snapshot.state !== "exported") {
    throw new CliUserError("Only an approved run can be exported. Review and approve it first.");
  }
  if (!hasCompletedIndependentCritique(snapshot)) {
    throw new CliUserError("A completed independent critic review is required before export.");
  }
  if (snapshot.artifact === null) throw new CliUserError("The approved run has no artifact.");
  const readinessFailure = exactApprovedArtifactFailure(snapshot);
  if (readinessFailure !== null) throw new CliUserError(readinessFailure);
  const format = parseExportFormat(formatInput);
  if (format === undefined) throw new CliUserError(`Unsupported export format: ${formatInput}.`);
  // An approval past the final CV checks already accepted the sections the draft lacks, so the
  // export renders what the person approved instead of refusing it again.
  const approvedPastChecks = snapshot.approvedArtifact?.readinessOverride !== undefined;
  const renderOptions: RenderOptions = {
    requiredSections: approvedPastChecks ? [] : config.requiredSections,
    ...(config.maxWords === undefined ? {} : { maxWords: config.maxWords }),
    ...(config.maxCharacters === undefined ? {} : { maxCharacters: config.maxCharacters }),
    allowUnbackedClaims: false,
    generatedAt: timestamp(),
    templateId:
      templateId ??
      defaultExportTemplateId(await readRunPageTarget(storage, snapshot.contextSnapshotId)),
  };
  return { runId, format, snapshot, artifact: snapshot.artifact, renderOptions };
}

/** An approved run rendered and checked as an export would be, without saving anything. */
export interface RenderedExport {
  readonly runId: string;
  readonly format: OutputFormat;
  readonly rendered: RenderedDocument;
  readonly qa: ExportRenderingQaResult;
}

/**
 * Renders an approved run exactly as `exportApprovedRun` would, with the same checks and rendering
 * QA, but writes no document, records no export and leaves the run's state alone (#2497).
 */
export async function renderApprovedRun(
  dependencies: Omit<ExportRunDependencies, "exportBlobs">,
  rootInput: string,
  runIdInput: string | undefined,
  formatInput: string,
  options: ExportRunOptions = {},
): Promise<RenderedExport> {
  const root = resolve(rootInput);
  const config = await dependencies.readWorkspace(root);
  const storage = await dependencies.openStorage(root);
  try {
    const ready = await readExportReadyRun(
      config,
      storage,
      runIdInput,
      formatInput,
      options.templateId,
    );
    const { rendered, qa } = await renderChecked(
      ready.artifact,
      ready.format,
      ready.renderOptions,
      options.printPdf,
    );
    return { runId: ready.runId, format: ready.format, rendered, qa };
  } finally {
    await storage.close();
  }
}

/**
 * Render an approved run to a local document, record the export, and mark the run exported. The
 * chosen template is recorded on the export, and the length warning measures against its page
 * target; without a template the run's writing-policy target applies and picks the template.
 */
export async function exportApprovedRun(
  dependencies: ExportRunDependencies,
  rootInput: string,
  runIdInput: string | undefined,
  outputPathInput: string | undefined,
  io: ApplicationIo,
  formatInput: string,
  options: ExportRunOptions = {},
): Promise<string> {
  const root = resolve(rootInput);
  const config = await dependencies.readWorkspace(root);
  const storage = await dependencies.openStorage(root);
  try {
    const runStore = createStorageRunStore(storage);
    const { runId, format, snapshot, artifact, renderOptions } = await readExportReadyRun(
      config,
      storage,
      runIdInput,
      formatInput,
      options.templateId,
    );
    const outputPath =
      outputPathInput === undefined
        ? join(root, "exports", `${runId}${extensionForFormat(format)}`)
        : resolve(root, outputPathInput);
    const { rendered, qa } = await renderChecked(artifact, format, renderOptions, options.printPdf);
    const stored = await dependencies.exportBlobs.put(outputPath, rendered.content);
    const outputChecksum = rendered.metadata.checksum;
    await storage.saveExport({
      id: exportRecordId(runId, outputChecksum, outputPath, rendered.metadata.generatedAt),
      workspaceId: config.id,
      runId,
      artifactId: artifact.id,
      format,
      status: "completed",
      outputPath,
      outputChecksum,
      createdAt: rendered.metadata.generatedAt,
      payload: {
        format,
        approved: true,
        artifactVersion: rendered.metadata.artifactVersion,
        ...exportTemplateRecord(rendered),
        mimeType: rendered.mimeType,
        // With the checksum, the stored blob's full reference, so a reader can verify the bytes.
        sizeBytes: stored.sizeBytes,
        renderingQa: qa.report,
      },
    });
    const transitionEngine = createOrchestrationEngine({ ...noopAgents(), store: runStore });
    await transitionEngine.markExported(runId);
    io.write(
      `Exported approved artifact v${rendered.metadata.artifactVersion} as ${format} to ${outputPath} (sha256 ${outputChecksum})`,
    );
    const lengthWarning = await exportLengthWarningLine(storage, snapshot, qa.pageOverflow, {
      templateId: rendered.metadata.renderingTemplate.id,
      explicit: options.templateId !== undefined,
    });
    if (lengthWarning !== undefined) io.write(lengthWarning);
    const placeholderWarning = exportPlaceholderWarningLine(artifact);
    if (placeholderWarning !== undefined) io.write(placeholderWarning);
    return outputPath;
  } finally {
    await storage.close();
  }
}
