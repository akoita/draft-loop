import type { AuthorAgent, RunBudget } from "@draft-loop/orchestrator";
import { type AssistantCv, assistantCvSchema } from "@draft-loop/schemas/assistant-cv";
import type { AuditTrailStoragePort, WorkspaceHistoryStorage } from "@draft-loop/storage";
import { CliUserError } from "../cli-user-error.js";
import type { WriterEdits } from "../writing-loop/line-format.js";
import { assistantCvEdits } from "./cv-draft-check.js";

/*
 * A run that reviews a CV the candidate's own assistant wrote (#4385). The CV is kept with the
 * run, takes the place of the first draft, and one review follows. Our writer never rewrites it by
 * itself: a revision is the candidate's to ask for.
 */

export const submittedCvEventType = "run.submitted-cv";

/** The assistant's CV with the run's own passage ids as sources. */
export type SubmittedCv = AssistantCv;

export interface SubmittedCvLocation {
  readonly storage: {
    readonly auditEvents?: Pick<WorkspaceHistoryStorage["auditEvents"], "findLatestAuditEvent">;
  };
  readonly workspaceId: string;
  readonly runId: string;
}

/** Keeps the CV with its run before the run is queued, so a worker finds it. */
export async function recordSubmittedCv(
  storage: Pick<AuditTrailStoragePort, "appendAuditEvent">,
  workspaceId: string,
  runId: string,
  cv: SubmittedCv,
): Promise<void> {
  await storage.appendAuditEvent({
    id: `submitted-cv:${runId}`,
    workspaceId,
    eventType: submittedCvEventType,
    entityType: "run",
    entityId: runId,
    payload: assistantCvSchema.parse(cv),
    createdAt: new Date().toISOString(),
  });
}

/** The CV a run was started with, or undefined for a run Redakloop writes itself. */
export async function readSubmittedCv({
  storage,
  workspaceId,
  runId,
}: SubmittedCvLocation): Promise<WriterEdits | undefined> {
  const event = await storage.auditEvents?.findLatestAuditEvent({
    workspaceId,
    eventType: submittedCvEventType,
    entityType: "run",
    entityId: runId,
  });
  if (event === undefined) return undefined;
  const cv = assistantCvSchema.safeParse(event.payload);
  // Never fall back to a written draft: the candidate asked for a review of their own.
  if (!cv.success) throw new CliUserError("The CV this run was started with cannot be read.");
  return assistantCvEdits(cv.data);
}

/** One round for a run on a submitted CV: the review, and no rewrite nobody asked for. */
export async function submittedCvBudget(
  location: SubmittedCvLocation,
  budget: RunBudget,
): Promise<RunBudget> {
  return (await readSubmittedCv(location)) === undefined ? budget : { ...budget, maxRounds: 1 };
}

/** The author of a run that may have been started with a CV: that CV is its first draft. */
export function withSubmittedCv(
  author: AuthorAgent,
  read: ((runId: string) => Promise<WriterEdits | undefined>) | undefined,
  authorOf: (submitted: WriterEdits) => AuthorAgent,
): AuthorAgent {
  if (read === undefined) return author;
  return {
    execute: async (request) => {
      const submitted = request.currentArtifact === null ? await read(request.runId) : undefined;
      return (submitted === undefined ? author : authorOf(submitted)).execute(request);
    },
  };
}
