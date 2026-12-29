import type { AgentTokenScope } from "@draft-loop/storage/agent-tokens";
import type { FastifyRequest } from "fastify";

/**
 * Which routes an agent token reaches, and with which scope (ADR 0011 D17, #2438). A route an
 * agent may use is in `agentRoutes`; every other route is in `humanOnlyRoutes`. A route in
 * neither is refused to agents, and the API's tests fail until someone classifies it.
 */
export interface AgentRouteRule {
  readonly scope: AgentTokenScope;
  /** A further check on the request, such as refusing a field only the person may set. */
  readonly allows?: (request: FastifyRequest) => boolean;
  /** Why `allows` refused, for the agent to read. */
  readonly refusal?: string;
  /** What a start reserves against the token's monthly spend cap (`agent-spend-gate.ts`). */
  readonly charge?: "run" | "draft";
}

const workspace = "/v1/workspaces/:workspaceId";

/** Each scope as the token form in Settings > Agents names it, for a refusal (#2534). */
const agentScopeNames: Readonly<Record<AgentTokenScope, string>> = {
  journal: "Work journal",
  "applications:read": "Read applications",
  "jobs:write": "Add jobs",
  "drafts:read": "Read CVs and drafts",
  "runs:start": "Start runs and drafts",
  "evidence:write": "File project cards",
  "profile:suggest": "Read the profile and suggest updates",
  "review:read": "Read reviews",
  "review:decide": "Decide findings",
  "cv:write": "Write CVs from your evidence",
};

/** Keys are `METHOD /route/:param`, as Fastify names a route. */
export const agentRoutes: Readonly<Record<string, AgentRouteRule>> = {
  [`POST ${workspace}/work-journal/notes`]: { scope: "journal" },
  // A project card waits for the candidate's approval like a note; its own scope (#2895).
  [`POST ${workspace}/work-journal/projects`]: { scope: "evidence:write" },
  // Feedback goes with the journal scope, the one a token holds by default (#2843).
  [`POST ${workspace}/feedback`]: { scope: "journal" },
  // The user guide holds no candidate material; it goes with the default scope too (#2881).
  [`GET ${workspace}/help`]: { scope: "journal" },
  // Whole notes stay with the candidate's review; an agent lists titles only.
  [`GET ${workspace}/work-journal/notes`]: {
    scope: "journal",
    allows: (request) => {
      const fields = (request.query as { readonly fields?: unknown } | undefined)?.fields;
      return fields === undefined || fields === "titles";
    },
    refusal: "An agent token lists work journal notes by title only.",
  },
  // The reviewed profile without never-say facts, and changes that wait for a person (#3072).
  [`GET ${workspace}/agent-profile`]: { scope: "profile:suggest" },
  [`GET ${workspace}/agent-profile/suggestions`]: { scope: "profile:suggest" },
  [`GET ${workspace}/agent-profile/ledger`]: { scope: "profile:suggest" },
  [`POST ${workspace}/agent-profile/suggestions`]: { scope: "profile:suggest" },
  [`GET ${workspace}/applications`]: { scope: "applications:read" },
  [`GET ${workspace}/applications/:applicationId`]: { scope: "applications:read" },
  [`GET ${workspace}/applications/:applicationId/job`]: { scope: "applications:read" },
  [`GET ${workspace}/runs/:runId`]: { scope: "applications:read" },
  // The credit balance and what a run cost (#3407): amounts only. Buying stays with the person.
  [`GET ${workspace}/credits`]: { scope: "applications:read" },
  [`GET ${workspace}/runs/:runId/usage`]: { scope: "applications:read" },
  // What the candidate already exported or saved, never a run's open draft or findings (#2569).
  [`GET ${workspace}/runs/:runId/exports`]: { scope: "drafts:read" },
  [`GET ${workspace}/runs/:runId/exports/:exportId/content`]: { scope: "drafts:read" },
  // The approved draft rendered on request and stored nowhere; get_cv reads it as Markdown only
  // for a CV the candidate already exported in another format.
  [`POST ${workspace}/runs/:runId/export-preview`]: { scope: "drafts:read" },
  [`GET ${workspace}/applications/:applicationId/material`]: { scope: "drafts:read" },
  // Names the candidate's sources and lines per requirement, never quotes them (#3010).
  [`GET ${workspace}/runs/:runId/requirement-evidence`]: { scope: "drafts:read" },
  // A run's review: the draft waiting for approval and its findings, read only (#3406). Every
  // decision on it, the edits and the approval stay with the person.
  [`GET ${workspace}/runs/:runId/review`]: { scope: "review:read" },
  // The candidate's decisions on findings and their block edits, asked of their agent (#3410).
  // A rejection or a known gap carries the reason; approving stays with the person.
  [`PUT ${workspace}/runs/:runId/findings/:findingId/decision`]: {
    scope: "review:decide",
    allows: (request) => {
      const body = request.body as { readonly decision?: unknown; readonly rationale?: unknown };
      const needsReason = body?.decision === "rejected" || body?.decision === "overridden";
      return !needsReason || (typeof body.rationale === "string" && body.rationale.trim() !== "");
    },
    refusal: "An agent records a rejection or a known gap with the candidate's reason (rationale).",
  },
  [`PUT ${workspace}/runs/:runId/edits/:blockId`]: { scope: "review:decide" },
  // Another round, a pause, a resume or a stop the candidate asked for (#3412). A revision
  // reserves a run's cost limit against the agent's monthly spend cap, as a start does.
  [`POST ${workspace}/runs/:runId/revision`]: { scope: "review:decide", charge: "run" },
  [`POST ${workspace}/runs/:runId/pause`]: { scope: "review:decide" },
  [`POST ${workspace}/runs/:runId/resume`]: { scope: "review:decide" },
  [`POST ${workspace}/runs/:runId/stop`]: { scope: "review:decide" },
  [`POST ${workspace}/runs/:runId/return-to-checked`]: { scope: "review:decide" },
  [`POST ${workspace}/runs/:runId/set-aside`]: { scope: "review:decide" },
  // The findings report (#3424): findings, decisions, coverage and evidence references, never
  // the draft's text or an evidence excerpt.
  [`GET ${workspace}/runs/:runId/findings-report`]: { scope: "review:read" },
  // Runs within the token's monthly spend cap (#2599), on a brief the person reviewed; the
  // models, the career profile and every decision on the draft stay with the person.
  [`GET ${workspace}/runs/estimate`]: { scope: "runs:start" },
  [`POST ${workspace}/runs`]: {
    scope: "runs:start",
    charge: "run",
    allows: (request) => {
      const body = request.body as Record<string, unknown> | undefined;
      return (
        body !== undefined &&
        typeof body.applicationId === "string" &&
        body.opportunityBrief !== undefined &&
        body.modelProfiles === undefined &&
        body.candidateProfile === undefined
      );
    },
    refusal:
      "An agent token starts a run on an application's reviewed brief only (applicationId and opportunityBrief); the models and the career profile are the person's choice in Redakloop.",
  },
  // A cover letter or interview questions within the same cap (#2601), on the default model.
  [`POST ${workspace}/applications/:applicationId/material`]: {
    scope: "runs:start",
    charge: "draft",
    allows: (request) => (request.body as Record<string, unknown> | undefined)?.model === undefined,
    refusal:
      "An agent token drafts with the default model only; choosing another model is the person's choice in Redakloop.",
  },
  // A cover letter writing kit (#3278) within the same cap: notes and cited facts, no letter.
  [`POST ${workspace}/applications/:applicationId/cover-letter-kit`]: {
    scope: "runs:start",
    charge: "draft",
  },
  // Check my letter (#3280): findings on the candidate's own letter, within the same cap.
  [`POST ${workspace}/applications/:applicationId/cover-letter-check`]: {
    scope: "runs:start",
    charge: "draft",
  },
  // The career passages a CV is written from, and the check of that CV (#4385): their own scope,
  // because the passages leave for the assistant's account. Served only where it is turned on.
  [`GET ${workspace}/applications/:applicationId/cv-material`]: { scope: "cv:write" },
  [`POST ${workspace}/applications/:applicationId/cv-check`]: { scope: "cv:write" },
  // Pasted job text only: approving a job page fetch stays with the person (D17).
  [`POST ${workspace}/applications`]: {
    scope: "jobs:write",
    allows: (request) => {
      const body = request.body as Record<string, unknown> | undefined;
      return (
        body !== undefined &&
        typeof body.jobText === "string" &&
        body.jobUrl === undefined &&
        body.jobUrlApproved === undefined
      );
    },
    refusal:
      "An agent token adds a job from pasted job text only; a job page address needs the person's approval in Redakloop.",
  },
};

/** Routes only the person reaches: decisions, consent, settings, records and tokens (D17). */
export const humanOnlyRoutes: readonly string[] = [
  "DELETE /v1/account",
  "DELETE /v1/knowledge-bases/:knowledgeBaseId/sensitivity-rules/:ruleId",
  "DELETE /v1/operator/organisations/:organisationId",
  "DELETE /v1/organisation",
  "DELETE /v1/organisation/members/:memberId",
  "DELETE /v1/workspaces/:workspaceId",
  "DELETE /v1/workspaces/:workspaceId/agent-connections",
  "DELETE /v1/workspaces/:workspaceId/agent-tokens/:tokenId",
  "DELETE /v1/workspaces/:workspaceId/application-folders/:folderId",
  "DELETE /v1/workspaces/:workspaceId/applications/:applicationId/material/:materialId",
  "DELETE /v1/workspaces/:workspaceId/applications/:applicationId/research-briefs/:briefId",
  "DELETE /v1/workspaces/:workspaceId/members/:memberId",
  "DELETE /v1/workspaces/:workspaceId/profiles/:profileId/derivation",
  "DELETE /v1/workspaces/:workspaceId/runs/:runId/share",
  "GET /speech-models/manifest.json",
  "GET /v1/application-material/models",
  "GET /v1/auth/config",
  "GET /v1/health",
  "GET /v1/help",
  "GET /v1/knowledge-bases",
  "GET /v1/knowledge-bases/:knowledgeBaseId/sensitivity-rules",
  "GET /v1/knowledge-bases/:knowledgeBaseId/sources",
  "GET /v1/knowledge-bases/:knowledgeBaseId/sources/:sourceId/file",
  "GET /v1/me",
  "GET /v1/me/approval-email",
  "GET /v1/me/display-preference",
  "GET /v1/me/screen-language",
  "GET /v1/model-catalog",
  "GET /v1/operator/feedback",
  "GET /v1/operator/feedback/:noteId",
  "GET /v1/operator/organisations/:organisationId/credits",
  "GET /v1/operator/organisations/:organisationId/runs/:runId/trace",
  "GET /v1/operator/usage-funnel",
  "GET /v1/organisation/credits",
  "GET /v1/organisation/members",
  "GET /v1/service-notice",
  "GET /v1/usage",
  "GET /v1/workspaces",
  "GET /v1/workspaces/:workspaceId",
  "GET /v1/workspaces/:workspaceId/activity",
  "GET /v1/workspaces/:workspaceId/agent-connections",
  "GET /v1/workspaces/:workspaceId/agent-tokens",
  "GET /v1/workspaces/:workspaceId/application-folders",
  "GET /v1/workspaces/:workspaceId/archive",
  "GET /v1/workspaces/:workspaceId/export",
  "GET /v1/workspaces/:workspaceId/career-interview/sessions/:sessionId",
  "GET /v1/workspaces/:workspaceId/career-interview/sessions/current",
  "GET /v1/workspaces/:workspaceId/career-interview/sessions/:sessionId/conflicts",
  "GET /v1/workspaces/:workspaceId/consents",
  "GET /v1/workspaces/:workspaceId/fact-usage",
  "GET /v1/workspaces/:workspaceId/career-repositories",
  "GET /v1/workspaces/:workspaceId/career-certifications",
  "GET /v1/workspaces/:workspaceId/runs/:runId/share",
  "GET /v1/workspaces/:workspaceId/writing-samples",
  "GET /v1/workspaces/:workspaceId/members",
  "GET /v1/workspaces/:workspaceId/opportunities/:briefId",
  "GET /v1/workspaces/:workspaceId/opportunities/:briefId/versions",
  "GET /v1/workspaces/:workspaceId/preference-suggestions",
  "GET /v1/workspaces/:workspaceId/profiles",
  "GET /v1/workspaces/:workspaceId/profiles/:profileId",
  "GET /v1/workspaces/:workspaceId/profiles/:profileId/derivation",
  "GET /v1/workspaces/:workspaceId/profiles/:profileId/derivation-estimate",
  "GET /v1/workspaces/:workspaceId/profiles/:profileId/freshness",
  "GET /v1/workspaces/:workspaceId/profiles/:profileId/suggestions",
  "GET /v1/workspaces/:workspaceId/profiles/:profileId/versions",
  "GET /v1/workspaces/:workspaceId/review-state",
  "GET /v1/workspaces/:workspaceId/runs/:runId/record",
  // Holds every draft version, so it stays with the person, like the open draft (#2569).
  "GET /v1/workspaces/:workspaceId/runs/:runId/analysis",
  "GET /v1/workspaces/:workspaceId/runs/:runId/trace",
  "GET /v1/workspaces/:workspaceId/screening",
  "GET /v1/workspaces/:workspaceId/work-journal/intake",
  "GET /v1/workspaces/:workspaceId/work-journal/notes/:noteId",
  "GET /v1/workspaces/:workspaceId/writing-policy",
  "GET /v1/workspaces/:workspaceId/writing-policy/versions",
  "GET /v1/workspaces/:workspaceId/writing-policy/versions/:checksum",
  "GET /v1/writing-policy-template",
  "PATCH /v1/operator/feedback/:noteId",
  "PATCH /v1/organisation/members/:memberId",
  "PATCH /v1/workspaces/:workspaceId/application-folders/:folderId",
  "PATCH /v1/workspaces/:workspaceId/applications/:applicationId",
  "PATCH /v1/workspaces/:workspaceId/models",
  "PATCH /v1/workspaces/:workspaceId/opportunities/:briefId",
  "PATCH /v1/workspaces/:workspaceId/profiles/:profileId",
  "PATCH /v1/workspaces/:workspaceId/runs/:runId/share",
  "POST /v1/auth/proof",
  "POST /v1/client-errors",
  // A person's own note; an agent sends one through the record's address below.
  "POST /v1/feedback",
  "POST /v1/knowledge-bases",
  "POST /v1/knowledge-bases/:knowledgeBaseId/sensitivity-rules",
  "POST /v1/knowledge-bases/:knowledgeBaseId/sources",
  "POST /v1/operator/feedback/:noteId/reply",
  "POST /v1/operator/organisations",
  "POST /v1/operator/organisations/:organisationId/credit-grants",
  "POST /v1/organisation/members",
  "POST /v1/shared-reviews/open",
  "POST /v1/workspaces/:workspaceId/agent-tokens",
  "POST /v1/workspaces/:workspaceId/application-folders",
  "POST /v1/workspaces/:workspaceId/runs/:runId/share/preview",
  // A person asks the support assistant; an agent reads the guide through search_help (#2882).
  "POST /v1/workspaces/:workspaceId/support/conversations",
  "POST /v1/workspaces/:workspaceId/support/conversations/:conversationId/handoff",
  "POST /v1/workspaces/:workspaceId/support/conversations/:conversationId/messages",
  "GET /v1/workspaces/:workspaceId/applications/:applicationId/material/:materialId/document",
  // Research briefs reach agents only with the drafts' read tool, if ever.
  "GET /v1/workspaces/:workspaceId/applications/:applicationId/research-briefs",
  "GET /v1/workspaces/:workspaceId/applications/:applicationId/research-briefs/:briefId",
  // A research run searches the web, so only the person approves it (#2560).
  "GET /v1/workspaces/:workspaceId/applications/:applicationId/research",
  "POST /v1/workspaces/:workspaceId/applications/:applicationId/research",
  // Reading a job page needs the person's approval in Redakloop, as adding one by address does.
  "POST /v1/workspaces/:workspaceId/applications/:applicationId/job/copy",
  // Replacing the job may approve a page fetch, which stays with the person.
  "PUT /v1/workspaces/:workspaceId/applications/:applicationId/job",
  "PUT /v1/workspaces/:workspaceId/applications/:applicationId/job/from-file",
  "POST /v1/workspaces/:workspaceId/applications/:applicationId/material/:materialId/versions",
  "POST /v1/workspaces/:workspaceId/applications/from-file",
  "POST /v1/workspaces/:workspaceId/career-interview/sessions",
  "POST /v1/workspaces/:workspaceId/career-interview/sessions/:sessionId/actions",
  "POST /v1/workspaces/:workspaceId/consents",
  "POST /v1/workspaces/:workspaceId/opportunities",
  "POST /v1/workspaces/:workspaceId/opportunities/:briefId/review",
  "POST /v1/workspaces/:workspaceId/preference-suggestions/:suggestionId/accept",
  "POST /v1/workspaces/:workspaceId/preference-suggestions/:suggestionId/dismiss",
  "POST /v1/workspaces/:workspaceId/profiles/:profileId/derivation",
  // A line the person adds to the draft under review from their own accomplishments (#3876).
  "PUT /v1/workspaces/:workspaceId/runs/:runId/additions/:additionId",
  "DELETE /v1/workspaces/:workspaceId/runs/:runId/additions/:additionId",
  // The candidate's own corrections to their accomplishment ledger (#3530).
  // The candidate's own check of their ledger for contradictions: it spends their model calls.
  "POST /v1/workspaces/:workspaceId/profiles/:profileId/ledger/contradictions",
  // Which of their code repositories Redakloop may read is the candidate's own choice (#4200).
  "POST /v1/workspaces/:workspaceId/career-repositories/search",
  "POST /v1/workspaces/:workspaceId/career-repositories/reads",
  "POST /v1/workspaces/:workspaceId/career-repositories/facts-removal",
  // What their own files say about their certifications is theirs to add and take out (#4229).
  "POST /v1/workspaces/:workspaceId/career-certifications",
  "POST /v1/workspaces/:workspaceId/career-certifications/entries",
  "POST /v1/workspaces/:workspaceId/career-certifications/pdf",
  // The candidate's own pass to name their projects: it spends their model calls.
  "POST /v1/workspaces/:workspaceId/profiles/:profileId/project-names",
  "POST /v1/workspaces/:workspaceId/profiles/:profileId/project-names/answers",
  "POST /v1/workspaces/:workspaceId/profiles/:profileId/ledger/corrections",
  "POST /v1/workspaces/:workspaceId/profiles/:profileId/review",
  "POST /v1/workspaces/:workspaceId/profiles/:profileId/suggestions/:suggestionId/reject",
  "POST /v1/workspaces/:workspaceId/profiles/:profileId/suggestions/accept",
  "POST /v1/workspaces/:workspaceId/runs/:runId/approve",
  "POST /v1/workspaces/:workspaceId/runs/:runId/exports",
  "POST /v1/workspaces/:workspaceId/screening/:resultId/release",
  "POST /v1/workspaces/:workspaceId/work-journal/notes/:noteId/review",
  "PUT /v1/me/approval-email",
  "PUT /v1/me/display-preference",
  "PUT /v1/me/screen-language",
  "PUT /v1/operator/organisations/:organisationId/plan",
  "PUT /v1/workspaces/:workspaceId",
  "PUT /v1/workspaces/:workspaceId/agent-connections",
  "PUT /v1/workspaces/:workspaceId/applications/:applicationId/chosen-run",
  "PUT /v1/workspaces/:workspaceId/applications/:applicationId/language",
  "PUT /v1/workspaces/:workspaceId/applications/:applicationId/models",
  "PUT /v1/workspaces/:workspaceId/autopilot",
  "PUT /v1/workspaces/:workspaceId/budget",
  "PUT /v1/workspaces/:workspaceId/name",
  "PUT /v1/workspaces/:workspaceId/fact-usage",
  "PUT /v1/workspaces/:workspaceId/career-repositories",
  "PUT /v1/workspaces/:workspaceId/career-certifications",
  "PUT /v1/workspaces/:workspaceId/runs/:runId/share",
  "PUT /v1/workspaces/:workspaceId/writing-samples",
  "PUT /v1/workspaces/:workspaceId/knowledge-selection",
  "PUT /v1/workspaces/:workspaceId/members/:memberId",
  "PUT /v1/workspaces/:workspaceId/work-journal/intake",
  // Batch decisions for the screen; agents use the single-decision route.
  "PUT /v1/workspaces/:workspaceId/runs/:runId/findings/decisions",
  "PUT /v1/workspaces/:workspaceId/writing-policy",
];

export function agentRouteKey(method: string, routeUrl: string | undefined): string {
  return `${method.toUpperCase()} ${routeUrl ?? ""}`;
}

export type AgentAdmission =
  | { readonly outcome: "allowed"; readonly scope: AgentTokenScope }
  | { readonly outcome: "refused"; readonly message: string };

/**
 * Whether an agent token with these scopes may make this request in its own workspace. The
 * body check runs in a later hook, once Fastify has parsed it, through `admitAgentBody`.
 */
export function admitAgentRoute(
  request: FastifyRequest,
  token: { readonly workspaceId: string; readonly scopes: readonly AgentTokenScope[] },
): AgentAdmission {
  const rule = agentRoutes[agentRouteKey(request.method, request.routeOptions.url)];
  if (rule === undefined) {
    return { outcome: "refused", message: "An agent token cannot reach this route." };
  }
  const params = request.params as { readonly workspaceId?: unknown } | undefined;
  if (params?.workspaceId !== token.workspaceId) {
    return { outcome: "refused", message: "An agent token reaches only its own workspace." };
  }
  if (!token.scopes.includes(rule.scope)) {
    return {
      outcome: "refused",
      message: `This agent token lacks the "${rule.scope}" scope (${agentScopeNames[rule.scope]} on the token form); create a token with it in Settings > Agents.`,
    };
  }
  if (request.method === "GET" && rule.allows !== undefined && !rule.allows(request)) {
    return {
      outcome: "refused",
      message: rule.refusal ?? "An agent token cannot make this request.",
    };
  }
  return { outcome: "allowed", scope: rule.scope };
}

/** The body check of a route admitted above; true when the route has none or it passes. */
export function admitAgentBody(request: FastifyRequest): AgentAdmission | undefined {
  const rule = agentRoutes[agentRouteKey(request.method, request.routeOptions.url)];
  if (rule?.allows === undefined || request.method === "GET") return undefined;
  return rule.allows(request)
    ? { outcome: "allowed", scope: rule.scope }
    : { outcome: "refused", message: rule.refusal ?? "An agent token cannot make this request." };
}
