import { createHash } from "node:crypto";
import {
  workJournalNoteInputSchema,
  workJournalNoteListItemSchema,
  workJournalNoteStatuses,
} from "@draft-loop/schemas/work-journal";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { type ApplicationsApi, registerApplicationTools } from "./applications.js";
import { type WorkJournalApi, WorkJournalApiError } from "./client.js";
import { type CreditsApi, registerCreditTools } from "./credits.js";
import { type DraftsApi, registerDraftTools } from "./drafts.js";
import { type FeedbackApi, registerFeedbackTools } from "./feedback.js";
import { type HelpApi, registerHelpTools } from "./help.js";
import { type MaterialApi, registerMaterialTools } from "./material.js";
import { type OperatorFeedbackApi, registerOperatorFeedbackTools } from "./operator-feedback.js";
import { type ProfileApi, registerProfileTools } from "./profile.js";
import { type ProjectsApi, registerProjectTools } from "./projects.js";
import { registerApplicationPrompts } from "./prompts.js";
import { type ReviewApi, registerReviewTools } from "./review.js";
import { type ReviewDecisionsApi, registerReviewDecisionTools } from "./review-decisions.js";
import { type RunActionsApi, registerRunActionTools } from "./run-actions.js";
import { type RunsApi, registerRunTools } from "./runs.js";
import { registerServiceNoticeTools, type ServiceNoticeApi } from "./service-notice.js";

/**
 * The Redakloop MCP server (ADR 0011 D17, #2023, #2440). A host agent records notable work it
 * helped ship as a note the candidate reviews in Redakloop, lists what it recorded, and, where
 * its token's scopes allow, lists job applications, adds one from pasted job text and follows a
 * run. Decisions stay in Redakloop. The rule of what to record travels with the server, in the tool description,
 * the guide resource, the prompt and the instructions.
 */

export const serverVersion = "0.2.0";

export const serverInstructions = [
  "Redakloop keeps the candidate's career evidence; record_work files a note about notable work you just helped ship, which waits for the candidate's review and never becomes a CV claim by itself.",
  "Call it after a merge or release that a hiring manager would care about, never for routine fixes, and never include secrets, customer data or anything the candidate asked you to keep private.",
  "Read draftloop://work-journal/guide when unsure, and use list_work to avoid recording the same work twice.",
  "list_applications, get_application and get_run_status show the candidate's job applications and where their CV runs stand, each application with its next_step as Redakloop's screens name it; get_job_text reads the job description one keeps; get_cv, list_materials and get_material read the CV the candidate exported and the cover letters, interview preparation guides and interview questions they saved; get_requirement_evidence shows which of their sources support each requirement of a run; add_job adds an application from a job description the candidate pasted; estimate_run prices a CV run and start_cv_run starts one, draft_cover_letter and draft_interview_prep write and save a draft, get_cover_letter_kit prepares the material for the candidate to write their own letter, and check_cover_letter checks the letter they wrote without rewriting it, each within the token's monthly spend cap and only when the candidate asked.",
  "add_project files a project card about one code repository you read on the candidate's machine, counted from git and shown to the candidate first; it never takes code (draftloop://projects/guide).",
  "get_profile reads the candidate's reviewed career profile with fact ids, without the facts they marked never to say; suggest_profile_update files one change with the words behind it, which waits for the candidate's decision, and list_profile_suggestions shows what you filed and how it stands.",
  "send_feedback passes the candidate's own note about Redakloop to the people who run it, only when they ask.",
  "search_help and draftloop://help/guide/en (or /fr) hold Redakloop's user guide: answer the candidate's questions about using Redakloop from it.",
  "A refusal coded service_maintenance means Redakloop paused changes for planned maintenance: service_notice says until when; tell the candidate and wait instead of retrying.",
  "get_credits says how many credits are left and what a run cost; buying credits stays in Redakloop.",
  "get_review reads a run's review: whether the candidate can approve it, why not in plain words, each finding and the draft under review, so you can explain it and help them decide; get_findings_report gives every round's findings, decisions and coverage as JSON or Markdown, for analysis at any moment of a run.",
  "When the candidate asks, decide_findings records their decisions on findings (a reason in their words for reject and known_gap) and edit_draft_block replaces a block of the draft; request_revision, pause_run, resume_run and stop_run act on the run; say what you will record before calling, and never decide on your own judgment.",
  "Approving a draft, exporting and every setting stay with the candidate in Redakloop: say what waits for them instead of trying.",
  "A refusal that names a missing scope means the candidate must create a token with it under Agents in Redakloop's Settings.",
].join(" ");

export const recordWorkDescription = `File a note about notable work you just helped the candidate ship, for their career evidence. The note waits in Redakloop's Work journal until the candidate approves, edits or discards it.

Record when: a feature, integration or migration was merged or released; a named technology was adopted (for example a payments provider, a database, a protocol); a measured improvement landed (latency, cost, error rate), with how it was measured.
One note per user-visible feature: do not fold unrelated small changes into a bigger note.
Write the summary as career evidence a hiring manager reads: the problem in one sentence, what shipped in plain words, and the outcome or scale (users, languages, cost cap, error rate). Library and internal names go in technologies, not the summary.
Never record: typo fixes, formatting, dependency bumps, refactors without an outcome, work still in progress, or work the candidate did not take part in.
Never include: keys, tokens, passwords, connection strings, customer or personal data, or text from private documents. Links are stored and never fetched; a private project's repository is withheld from model providers.
candidate_role says what the candidate did: designed, implemented, directed or reviewed. Do not overstate it.
Use amends with a note id to correct a pending note, and dry_run to check a note without storing it.`;

export const listWorkDescription =
  "List the work journal notes already recorded, by title, dates, technologies and status, so you can avoid recording the same work twice or amend a pending note. It never returns summaries, links or metrics.";

export const guideText = `# Redakloop work journal: what to record

Record notable work that a hiring manager would ask about, once it has shipped. A note is evidence for the candidate to review, never a CV claim.

## Record

1. "Added card payments with a hosted checkout and webhooks" after the pull request merged: category payments, technologies Stripe and TypeScript, role implemented.
2. "Moved session storage from Redis to Postgres with no downtime" after the release: category migration, a metric only if it was measured, with how_measured.
3. "Designed the event schema the three services now share" after the design was accepted and built: category design, role designed.

## Write the summary as evidence

Say the problem, what shipped in plain words, and the outcome or scale. Library and internal names go in technologies, not the summary.

- Good: "Candidates waited for a support agent to change plans. Added self-serve plan changes with prorated card charges; plan-change tickets fell by about half in the first month."
- Bad: "Wired the BillingService to the Stripe SDK via a new PlanChangeHandler and added a pg-boss job for proration." It names parts, not the problem or the result.

## One note per feature

Record one note per user-visible feature, integration or migration. A small unrelated change gets its own note, or none if it is not notable; never fold it into a bigger note.

## Do not record

1. A typo fix, a lint fix or a dependency bump.
2. Work that is still on a branch, or that was reverted.
3. Anything the candidate only watched, or a role larger than what they did.

## Never include

Keys, tokens, passwords, connection strings, customer data, personal data or private document text. Links are stored, never fetched. For a private project, set visibility to private: its repository and links stay out of model input.
`;

export const logNotableWorkPrompt = `Look at what was merged or released in this session. If any of it is notable work by the record rule of draftloop://work-journal/guide, call list_work for the project first, then record_work once per user-visible feature that is not already recorded, with a summary that says the problem, what shipped and the outcome. Ask the candidate when their role or the project's visibility is unclear. If nothing is notable, record nothing and say so.`;

/**
 * What the agent is told when a call fails: the code, one sentence, and whether trying again later
 * can help (#2263). An unexpected failure inside this server is not retryable: the same call would
 * fail the same way.
 */
function failure(error: unknown) {
  const refusal =
    error instanceof WorkJournalApiError
      ? {
          code: error.code,
          message: error.message,
          fields: error.fields,
          retryable: error.retryable,
        }
      : {
          code: "internal_error",
          message: "The Redakloop MCP server failed.",
          fields: [],
          retryable: false,
        };
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify({ error: refusal }) }],
  };
}

/** The same note sent twice in one session replays the first answer instead of recording again. */
function idempotencyKey(note: unknown): string {
  return `mcp-${createHash("sha256").update(JSON.stringify(note)).digest("hex").slice(0, 48)}`;
}

const recordOutputSchema = z.object({
  note_id: z.string().optional(),
  status: z.enum(["pending", "amended", "duplicate", "previously_discarded", "validated"]),
  duplicate_of: z.string().optional(),
  possible_duplicate_of: z.array(z.string()),
  screening: z.enum(["clear", "flagged", "unscreened"]).optional(),
  review_url: z.string().optional(),
  message: z.string(),
});

const listInputSchema = z.object({
  project: z.string().trim().min(1).max(120).optional().describe("Exact project name."),
  since: z.iso
    .datetime({ offset: true })
    .optional()
    .describe("Notes recorded at or after this time."),
  status: z.enum(workJournalNoteStatuses).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

const listOutputSchema = z.object({ notes: z.array(workJournalNoteListItemSchema) });

export function createWorkJournalMcpServer(
  api: WorkJournalApi,
  applications?: ApplicationsApi,
  drafts?: DraftsApi,
  runs?: RunsApi,
  material?: MaterialApi,
  feedback?: FeedbackApi,
  help?: HelpApi,
  projects?: ProjectsApi,
  /** Only with the operator's credential (#2877). */
  operatorFeedback?: OperatorFeedbackApi,
  /** Planned maintenance (#2967), read from the public route. */
  serviceNotice?: ServiceNoticeApi,
  /** The reviewed career profile and suggested updates (#3072). */
  profile?: ProfileApi,
  /** A run's review: draft, findings and why approval is blocked (#3406). */
  review?: ReviewApi,
  /** The credit balance and a run's cost (#3407). */
  credits?: CreditsApi,
  /** The candidate's decisions on findings and block edits, asked of the agent (#3410). */
  reviewDecisions?: ReviewDecisionsApi,
  /** Another round, a pause, a resume or a stop the candidate asked for (#3412). */
  runActions?: RunActionsApi,
): McpServer {
  const server = new McpServer(
    { name: "redakloop", version: serverVersion },
    { instructions: serverInstructions },
  );

  server.registerTool(
    "record_work",
    {
      title: "Record notable work",
      description: recordWorkDescription,
      inputSchema: workJournalNoteInputSchema,
      outputSchema: recordOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (note) => {
      try {
        const result = await api.record(note, idempotencyKey(note));
        const structured = { ...result, possible_duplicate_of: [...result.possible_duplicate_of] };
        return {
          structuredContent: structured,
          content: [{ type: "text", text: JSON.stringify(structured) }],
        };
      } catch (error) {
        return failure(error);
      }
    },
  );

  server.registerTool(
    "list_work",
    {
      title: "List recorded work",
      description: listWorkDescription,
      inputSchema: listInputSchema,
      outputSchema: listOutputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (query) => {
      try {
        const notes = [...(await api.list(query))];
        return {
          structuredContent: { notes },
          content: [{ type: "text", text: JSON.stringify({ notes }) }],
        };
      } catch (error) {
        return failure(error);
      }
    },
  );

  if (applications !== undefined) {
    registerApplicationTools(server, applications, failure);
    registerApplicationPrompts(server);
  }
  if (drafts !== undefined) registerDraftTools(server, drafts, failure);
  if (runs !== undefined) registerRunTools(server, runs, failure);
  if (material !== undefined) registerMaterialTools(server, material, failure);
  if (feedback !== undefined) registerFeedbackTools(server, feedback, failure);
  if (help !== undefined) registerHelpTools(server, help, failure);
  if (projects !== undefined) registerProjectTools(server, projects, failure);
  if (operatorFeedback !== undefined) {
    registerOperatorFeedbackTools(server, operatorFeedback, failure);
  }
  if (serviceNotice !== undefined) registerServiceNoticeTools(server, serviceNotice, failure);
  if (profile !== undefined) registerProfileTools(server, profile, failure);
  if (review !== undefined) registerReviewTools(server, review, failure);
  if (credits !== undefined) registerCreditTools(server, credits, failure);
  if (reviewDecisions !== undefined) {
    registerReviewDecisionTools(server, reviewDecisions, failure);
  }
  if (runActions !== undefined) registerRunActionTools(server, runActions, failure);

  server.registerResource(
    "work-journal-guide",
    "draftloop://work-journal/guide",
    {
      title: "What to record in the work journal",
      description: "The record and never-record rule, with three examples of each.",
      mimeType: "text/markdown",
    },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: guideText }] }),
  );

  server.registerPrompt(
    "log-notable-work",
    {
      title: "Log notable work",
      description: "Review this session's merged or released work and record what is notable.",
    },
    async () => ({
      messages: [{ role: "user", content: { type: "text", text: logNotableWorkPrompt } }],
    }),
  );

  return server;
}
