import { createHash } from "node:crypto";
import {
  workJournalNoteInputSchema,
  workJournalNoteListItemSchema,
  workJournalNoteStatuses,
} from "@draft-loop/schemas/work-journal";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { type ApplicationsApi, registerApplicationTools } from "./applications.js";
import { type AssistantCvApi, registerAssistantCvTools } from "./assistant-cv.js";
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
  "Redakloop keeps the candidate's career evidence; record_work files a note about notable work the candidate did with you, which waits for their review and never becomes a CV claim by itself.",
  "Call it when such work is resolved or understood, with or without a pull request: shipped, a fix verified, a root cause confirmed, a setup working end to end or a decision written down; never for routine chores or open work, and never with secrets, internal host or resource names, customer data or anything the candidate asked you to keep private.",
  "Read draftloop://work-journal/guide when unsure, and call list_work with the project first: it shows what is recorded and which repositories Redakloop already reads for merged work.",
  "list_applications, get_application and get_run_status show the candidate's job applications and where their CV runs stand, each application with its next_step as Redakloop's screens name it; get_job_text reads the job description one keeps; get_cv, list_materials and get_material read the CV the candidate exported and the cover letters, interview preparation guides and interview questions they saved; get_requirement_evidence shows which of their sources support each requirement of a run; add_job adds an application from a job description the candidate pasted; estimate_run prices a CV run and start_cv_run starts one, draft_cover_letter and draft_interview_prep write and save a draft, get_cover_letter_kit prepares the material for the candidate to write their own letter, and check_cover_letter checks the letter they wrote without rewriting it, each within the token's monthly spend cap and only when the candidate asked.",
  "add_project files a project card about one code repository you read on the candidate's machine, counted from git and shown to the candidate first; it never takes code (draftloop://projects/guide).",
  "get_profile reads the candidate's reviewed career profile with fact ids, without the facts they marked never to say; suggest_profile_update files one change with the words behind it, which waits for the candidate's decision, and list_profile_suggestions shows what you filed and how it stands; get_accomplishment_ledger reads every accomplishment the reviewed profile supports, each field quoted from the candidate's evidence or marked as an inference.",
  "send_feedback passes the candidate's own note about Redakloop to the people who run it, only when they ask.",
  "search_help and draftloop://help/guide/en (or /fr) hold Redakloop's user guide: answer the candidate's questions about using Redakloop from it.",
  "A refusal coded service_maintenance means Redakloop paused changes for planned maintenance: service_notice says until when; tell the candidate and wait instead of retrying.",
  "get_credits says how many credits are left and what a run cost; buying credits stays in Redakloop.",
  "get_review reads a run's review: whether the candidate can approve it, why not in plain words, each finding and the draft under review, so you can explain it and help them decide; get_findings_report gives every round's findings, decisions and coverage as JSON or Markdown, for analysis at any moment of a run.",
  "When the candidate asks, decide_findings records their decisions on findings (a reason in their words for reject and known_gap) and edit_draft_block replaces a block of the draft; request_revision, pause_run, resume_run, stop_run and return_to_checked_version act on the run; say what you will record before calling, and never decide on your own judgment.",
  "Approving a draft, exporting and every setting stay with the candidate in Redakloop: say what waits for them instead of trying.",
  "A refusal that names a missing scope means the candidate must create a token with it under Agents in Redakloop's Settings.",
].join(" ");

export const recordWorkDescription = `File a note about notable work the candidate did with you, for their career evidence. It waits in Redakloop's Work journal until the candidate approves, edits or discards it.

Record work once resolved or understood, by outcome: shipped (merged or released), fixed (applied and verified), diagnosed (root cause confirmed), configured (a setup working end to end) or decided (a design decision written down).
Record only when all four hold: 1. a skill a job asks for (performance, scaling, identity, data, security, infrastructure, integrations, incidents, architecture); 2. closed with proof, in verified_by unless shipped; 3. the candidate framed the problem, chose between options or did hands-on steps, not only said "go"; 4. list_work, called with the project, shows no note on the topic. If any fails, record nothing and say nothing.
When list_work names the repository under repositories_read, Redakloop reads its merged changes itself: for merged work, record only what they cannot show, such as the candidate's reasons, own part or a measured result.
Never include keys, tokens, passwords, connection strings, customer or personal data, private document text, host names, IP addresses, cloud resource or account names, log lines, or an employer's confidential incident details; describe the system's shape and scale instead.
Never record chores, dependency bumps, refactors without an outcome, open or abandoned work, or work the candidate only watched.
Summary: the problem, what the candidate decided or did in plain words, and the outcome or scale; not a log of your steps. Library names go in technologies.
One note per topic: dedupe_key is topic:<repository or project>/<short-slug>; amends with a note id grows or corrects a pending note; dry_run only checks one. Do not overstate candidate_role. Visibility is private unless the repository is public.`;

export const listWorkDescription =
  "List the work journal notes already recorded, by title, dates, technologies and status, so you can avoid recording the same work twice or amend a pending note. With project, repositories_read names the repositories of that name whose merged changes Redakloop reads itself. It never returns summaries, links or metrics.";

export const guideText = `# Redakloop work journal: what to record

Record notable work that a hiring manager would ask about, once it is resolved or understood. It need not end in a pull request: a bug hunted down, a performance problem explained, or a sign-in setup made to work proves a skill too. A note is evidence for the candidate to review, never a CV claim.

## The four tests

Record only when all four hold. Otherwise record nothing and say nothing.

1. **A skill a job asks for:** performance, scaling or load balancing, identity and auth, data, security, infrastructure, integrations, incidents or architecture. Not chores such as rerunning CI or renaming.
2. **Closed with proof:** shipped, or a fix verified, a cause confirmed, a setup working end to end, or a decision written down. Say how in verified_by.
3. **The candidate's own part:** they framed the problem, chose between hypotheses or options, or did hands-on steps. Not only "go".
4. **Not recorded yet:** call list_work first. Amend a pending note on the same topic instead of filing a second one.

## When Redakloop reads the repository

list_work with the project answers repositories_read: the repositories whose merged changes Redakloop reads by itself. Their features, stack and dates reach the profile without a note.

| The work | What to record |
| --- | --- |
| Merged in a repository listed there | Only what the repository cannot show: why the candidate chose this way, what they ruled out, their own part, a measured result. Nothing to add: no note |
| Merged in any other repository | A note, by the four tests |
| Private, or resolved without a merge | A note, by the four tests |

Use the repository's name as the project, so the note joins the same project in the profile.

## Outcomes

| outcome | When | The CV may say |
| --- | --- | --- |
| shipped (default) | Merged or released | built, shipped |
| fixed | A fix applied and verified, no pull request | fixed, resolved |
| diagnosed | A root cause found and confirmed | diagnosed, investigated |
| configured | A setup working end to end | set up, integrated |
| decided | A design decision written down | designed, chose |

Every outcome but shipped needs verified_by: one sentence on how it was checked.
A refusal coded outcome_not_accepted means the candidate accepts only shipped work: keep the note for later or drop it, and tell the candidate.

## Record

1. "Added card payments with a hosted checkout and webhooks" after the pull request merged: category payments, technologies Stripe and TypeScript, role implemented.
2. "Moved session storage from Redis to Postgres with no downtime" after the release: category migration, a metric only if it was measured, with how_measured.
3. "Traced slow search pages to a missing composite index" after the candidate and the agent profiled the query and confirmed the plan: outcome diagnosed, category performance, verified_by "query plan showed a sequential scan; the same query under the same load ran in 180 ms with the index on a copy".
4. "Set up OAuth sign-in for assistant connectors against a self-hosted identity provider" once a live sign-in worked from both assistants: outcome configured, category security, verified_by "signed in and listed the tools from both assistants".
5. "Chose Postgres full-text search with vectors over a separate search service" once the decision was written in an ADR: outcome decided, category design, role designed.

## Write the summary as evidence

Say the problem, what the candidate decided or did about it in plain words, and the outcome or scale. Write from the candidate's side, never as a log of the agent's steps, files or pull requests. Library and internal names go in technologies, not the summary.

- Good: "Candidates waited for a support agent to change plans. Added self-serve plan changes with prorated card charges; plan-change tickets fell by about half in the first month."
- Good: "An API behind a load balancer dropped about 1% of requests at peak. Traced it to an idle timeout shorter than the upstream keep-alive and confirmed it under load."
- Good, in a repository Redakloop reads: "Chose to keep search in the main database instead of adding a search service, after comparing cost and upkeep; designed the ranking and reviewed the change." The repository already shows that search was added.
- Bad: "Wired the BillingService to the Stripe SDK via a new PlanChangeHandler and added a pg-boss job for proration." It names parts, not the problem or the result.

## One note per topic

Record one note per feature, integration, migration or investigated problem. Set dedupe_key to topic:<repository or project>/<short-slug>; a later session on the same topic amends the pending note. A small unrelated change gets its own note, or none if it is not notable; never fold it into a bigger note.

## Do not record

1. A typo fix, a lint fix or a dependency bump.
2. Work still on a branch without a verified result, an open investigation, or work that was reverted.
3. Anything the candidate only watched, or a role larger than what they did.

## Never include

Keys, tokens, passwords, connection strings, customer data, personal data or private document text. Host names, IP addresses, cloud project, bucket, instance or account names, log lines and an employer's confidential incident details: describe the system's shape and scale instead ("a Postgres-backed API at about 300 requests per second"). Links are stored, never fetched. Work without a pull request defaults to visibility private; for a private project its repository and links stay out of model input.
`;

export const logNotableWorkPrompt = `Look at what this session merged, released, fixed, diagnosed, set up or decided. If any of it passes the four tests of draftloop://work-journal/guide, call list_work for the project first, then record_work once per topic that is not already recorded, with its outcome, verified_by unless it shipped, and a summary that says the problem, what the candidate decided or did, and the result. For merged work in a repository listed under repositories_read, record only what the repository cannot show. Ask the candidate when their role or the project's visibility is unclear. If nothing is notable, record nothing and say so.`;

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

const listOutputSchema = z.object({
  notes: z.array(workJournalNoteListItemSchema),
  repositories_read: z.array(z.string()),
});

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
  /** A CV the candidate's assistant writes (#4385); only where the deployment turns it on. */
  assistantCv?: AssistantCvApi,
): McpServer {
  const server = new McpServer(
    { name: "redakloop", version: serverVersion },
    { instructions: serverInstructions },
  );
  titleEveryToolAnnotation(server);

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
        const { notes, repositories_read } = await api.list(query);
        const structured = { notes: [...notes], repositories_read: [...repositories_read] };
        return {
          structuredContent: structured,
          content: [{ type: "text", text: JSON.stringify(structured) }],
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
  if (assistantCv !== undefined) registerAssistantCvTools(server, assistantCv, failure);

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

/**
 * Copies each tool's title into `annotations.title` too. Directories such as Claude's read the
 * human-readable name from the annotations, while older clients read the top-level title, so
 * every tool registered on this server carries both.
 */
export function titleEveryToolAnnotation(server: McpServer): void {
  const register = server.registerTool.bind(server) as (
    name: string,
    config: { title?: string; annotations?: Record<string, unknown> },
    callback: unknown,
  ) => unknown;
  server.registerTool = ((
    name: string,
    config: { title?: string; annotations?: Record<string, unknown> },
    callback: unknown,
  ) =>
    register(
      name,
      config.title === undefined
        ? config
        : { ...config, annotations: { title: config.title, ...config.annotations } },
      callback,
    )) as typeof server.registerTool;
}
