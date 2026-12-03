import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { WorkJournalApiError, type WorkspaceApiCall } from "./client.js";

/**
 * The agent channel's read tools for what the candidate already approved (#2569): the CV they
 * exported as Markdown, and the cover letters, interview guides and question sets they saved. They need
 * the `drafts:read` scope, which no token gets unless the candidate ticks it. A run's open draft,
 * its findings and the career evidence a draft cites never reach the agent through them.
 */

export interface AgentCv {
  readonly application_id: string;
  readonly run_id: string;
  readonly export_id: string;
  readonly exported_at: string;
  readonly markdown: string;
}

export interface AgentMaterialSummary {
  readonly material_id: string;
  readonly kind: string;
  readonly created_at: string | null;
  readonly edited: boolean;
  readonly based_on: string | null;
  readonly item_count: number;
}

export interface AgentMaterialItem {
  readonly question: string;
  readonly text: string;
  /** For an interview preparation guide: the item's section, and a likely question's trap. */
  readonly section?: string;
  readonly trap?: string;
}

export interface AgentMaterial extends AgentMaterialSummary {
  readonly items: readonly AgentMaterialItem[];
}

export interface DraftsApi {
  cv(applicationId: string): Promise<AgentCv>;
  materials(applicationId: string, kind?: string): Promise<readonly AgentMaterial[]>;
  requirementEvidence(runId: string): Promise<AgentRequirementEvidence>;
}

/** Which of the candidate's sources support each job requirement of a run (#3010). */
export interface AgentRequirementEvidence {
  readonly run_id: string;
  readonly matched_by: "meaning-and-keywords" | "keywords-only";
  readonly graded: boolean;
  readonly requirements: readonly {
    readonly requirement_id: string;
    readonly requirement: string | null;
    readonly evidence: readonly {
      readonly source: string | null;
      readonly lines: string | null;
      readonly match: "meaning" | "keywords" | "both";
      readonly score: number | null;
      readonly grade: "supports" | "partly-supports" | "does-not-support" | null;
    }[];
  }[];
}

interface RequirementEvidenceBody {
  readonly runId: string;
  readonly mode: "semantic" | "keyword";
  readonly grading?: "graded" | "failed";
  readonly requirements: readonly {
    readonly requirementId: string;
    readonly text?: string;
    readonly candidates: readonly {
      readonly origin: "semantic" | "keyword" | "both";
      readonly score?: number;
      readonly source?: string;
      readonly lineStart?: number;
      readonly lineEnd?: number;
      readonly grade?: "supports" | "partly-supports" | "does-not-support";
    }[];
  }[];
}

const matchOf = { semantic: "meaning", keyword: "keywords", both: "both" } as const;

function requirementEvidenceOf(body: RequirementEvidenceBody): AgentRequirementEvidence {
  return {
    run_id: body.runId,
    matched_by: body.mode === "semantic" ? "meaning-and-keywords" : "keywords-only",
    graded: body.grading === "graded",
    requirements: body.requirements.map(({ requirementId, text, candidates }) => ({
      requirement_id: requirementId,
      requirement: text ?? null,
      evidence: candidates.map((candidate) => ({
        source: candidate.source ?? null,
        lines:
          candidate.lineStart === undefined || candidate.lineEnd === undefined
            ? null
            : `${candidate.lineStart}-${candidate.lineEnd}`,
        match: matchOf[candidate.origin],
        score: candidate.score ?? null,
        grade: candidate.grade ?? null,
      })),
    })),
  };
}

interface ApplicationBody {
  readonly chosenRunId: string | null;
  readonly runs: readonly { readonly id: string; readonly updatedAt: string }[];
}

interface ExportBody {
  readonly id: string;
  readonly format: string;
  readonly createdAt: string;
}

interface MaterialBody {
  readonly id?: string;
  readonly kind: string;
  readonly created_at?: string;
  readonly based_on?: string;
  readonly items: readonly {
    readonly question: string;
    readonly text: string;
    readonly section?: string;
    readonly trap?: string;
    readonly edited?: boolean;
  }[];
}

const idPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,191}$/u;

function pathId(id: string, what: string): string {
  if (!idPattern.test(id)) {
    throw new WorkJournalApiError("invalid_id", `That is not a Redakloop ${what} id.`, [what]);
  }
  return encodeURIComponent(id);
}

/** The run whose CV the application uses: the one the candidate chose, else the latest. */
function cvRunOf(application: ApplicationBody): string | undefined {
  if (application.chosenRunId !== null) return application.chosenRunId;
  return [...application.runs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]?.id;
}

function materialOf(body: MaterialBody): AgentMaterial {
  // Citations stay out: they are the career facts the draft relies on, not the draft. A guide's
  // never-say list stays out too: it is what the candidate never wants said.
  const items = body.items
    .filter((item) => item.section !== "never-say")
    .map((item) => ({
      question: item.question,
      text: item.text,
      ...(item.section === undefined ? {} : { section: item.section }),
      ...(item.trap === undefined ? {} : { trap: item.trap }),
    }));
  return {
    material_id: body.id ?? "",
    kind: body.kind,
    created_at: body.created_at ?? null,
    edited: body.items.some((item) => item.edited === true),
    based_on: body.based_on ?? null,
    item_count: items.length,
    items,
  };
}

export function createDraftsApi(call: WorkspaceApiCall): DraftsApi {
  return {
    cv: async (applicationId) => {
      const application = (await call(`/applications/${pathId(applicationId, "application")}`, {
        method: "GET",
      })) as ApplicationBody;
      const runId = cvRunOf(application);
      if (runId === undefined) {
        throw new WorkJournalApiError(
          "no_cv",
          "This application has no CV run yet; the candidate starts one in Redakloop.",
        );
      }
      const { exports } = (await call(`/runs/${pathId(runId, "run")}/exports`, {
        method: "GET",
      })) as { readonly exports: readonly ExportBody[] };
      const newest = (entries: readonly ExportBody[]) =>
        [...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      const runPath = `/runs/${pathId(runId, "run")}`;
      const markdown = newest(exports.filter((entry) => entry.format === "markdown"));
      if (markdown !== undefined) {
        const text = (await call(
          `${runPath}/exports/${pathId(markdown.id, "export")}/content`,
          { method: "GET" },
          "text",
        )) as string;
        return {
          application_id: applicationId,
          run_id: runId,
          export_id: markdown.id,
          exported_at: markdown.createdAt,
          markdown: text,
        };
      }
      // Exported only as Word or PDF: the same approved draft, rendered as Markdown and stored
      // nowhere. A CV the candidate never exported stays unread (#2569).
      const exported = newest(exports);
      if (exported === undefined) {
        throw new WorkJournalApiError(
          "not_exported",
          "This CV has not been exported yet; the candidate approves the draft and exports it in Redakloop.",
        );
      }
      const text = (await call(
        `${runPath}/export-preview`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ format: "markdown" }),
        },
        "text",
      )) as string;
      return {
        application_id: applicationId,
        run_id: runId,
        export_id: exported.id,
        exported_at: exported.createdAt,
        markdown: text,
      };
    },
    materials: async (applicationId, kind) => {
      const query = kind === undefined ? "" : `?kind=${encodeURIComponent(kind)}`;
      const { drafts } = (await call(
        `/applications/${pathId(applicationId, "application")}/material${query}`,
        { method: "GET" },
      )) as { readonly drafts: readonly MaterialBody[] };
      return drafts.map(materialOf);
    },
    requirementEvidence: async (runId) =>
      requirementEvidenceOf(
        (await call(`/runs/${pathId(runId, "run")}/requirement-evidence`, {
          method: "GET",
        })) as RequirementEvidenceBody,
      ),
  };
}

export const getCvDescription =
  "Read, as Markdown, the CV the candidate approved and exported for one job application: the newest Markdown export of the run the application uses, or, when it was exported only as Word or PDF, the same approved draft rendered as Markdown. A CV never exported is not readable; the candidate exports it in Redakloop. Never write or change a CV here. Needs the drafts:read scope.";

export const listMaterialsDescription =
  "List the cover letters, interview preparation guides and interview question sets the candidate saved for one job application, newest first: id, kind, date and whether they edited it. It returns no text; call get_material for one. Needs the drafts:read scope.";

export const getMaterialDescription =
  "Read one saved cover letter, interview preparation guide or interview question set: its paragraphs, each question with its talking point, or each guide item with its section and, for a likely question, the trap to avoid. A guide's never-say list is left out. Quote it as the candidate saved it. Needs the drafts:read scope.";

export const getRequirementEvidenceDescription =
  "Read which of the candidate's evidence sources support each job requirement of one CV run: for each requirement, the sources best first with their lines, whether they matched by meaning, keywords or both, and, when the run graded them, whether each supports the requirement. It names sources but never quotes them. A run without requirement matching answers not_found. Use it to explain a draft or to see which requirements lack evidence; never as a CV claim. Needs the drafts:read scope.";

const kinds = ["cover-letter", "interview-guide", "interview-questions"] as const;

const summarySchema = z.object({
  material_id: z.string(),
  kind: z.string(),
  created_at: z.string().nullable(),
  edited: z.boolean(),
  based_on: z.string().nullable(),
  item_count: z.number().int(),
});

type Failure = (error: unknown) => {
  isError: boolean;
  content: { type: "text"; text: string }[];
};

function answer<T extends Record<string, unknown>>(structured: T) {
  return {
    structuredContent: structured,
    content: [{ type: "text" as const, text: JSON.stringify(structured) }],
  };
}

const applicationId = z.string().min(1).max(192);

/** Registers the drafts read tools on the server. */
export function registerDraftTools(server: McpServer, api: DraftsApi, failure: Failure): void {
  server.registerTool(
    "get_cv",
    {
      title: "Read an exported CV",
      description: getCvDescription,
      inputSchema: z.object({ application_id: applicationId }),
      outputSchema: z.object({
        application_id: z.string(),
        run_id: z.string(),
        export_id: z.string(),
        exported_at: z.string(),
        markdown: z.string(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ application_id }) => {
      try {
        return answer({ ...(await api.cv(application_id)) });
      } catch (error) {
        return failure(error);
      }
    },
  );

  server.registerTool(
    "list_materials",
    {
      title: "List saved cover letters and interview preparation",
      description: listMaterialsDescription,
      inputSchema: z.object({
        application_id: applicationId,
        kind: z.enum(kinds).optional().describe("Keep one kind; every kind by default."),
      }),
      outputSchema: z.object({ materials: z.array(summarySchema) }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ application_id, kind }) => {
      try {
        const materials = (await api.materials(application_id, kind)).map(
          ({ items: _items, ...summary }) => summary,
        );
        return answer({ materials });
      } catch (error) {
        return failure(error);
      }
    },
  );

  server.registerTool(
    "get_material",
    {
      title: "Read a saved cover letter or interview preparation",
      description: getMaterialDescription,
      inputSchema: z.object({ application_id: applicationId, material_id: applicationId }),
      outputSchema: summarySchema.extend({
        items: z.array(
          z.object({
            question: z.string(),
            text: z.string(),
            section: z.string().optional(),
            trap: z.string().optional(),
          }),
        ),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ application_id, material_id }) => {
      try {
        const found = (await api.materials(application_id)).find(
          (material) => material.material_id === material_id,
        );
        if (found === undefined) {
          throw new WorkJournalApiError(
            "not_found",
            "This application has no saved draft with that id; call list_materials.",
          );
        }
        return answer({ ...found, items: [...found.items] });
      } catch (error) {
        return failure(error);
      }
    },
  );

  server.registerTool(
    "get_requirement_evidence",
    {
      title: "Read which evidence supports each requirement",
      description: getRequirementEvidenceDescription,
      inputSchema: z.object({ run_id: applicationId }),
      outputSchema: z.object({
        run_id: z.string(),
        matched_by: z.enum(["meaning-and-keywords", "keywords-only"]),
        graded: z.boolean(),
        requirements: z.array(
          z.object({
            requirement_id: z.string(),
            requirement: z.string().nullable(),
            evidence: z.array(
              z.object({
                source: z.string().nullable(),
                lines: z.string().nullable(),
                match: z.enum(["meaning", "keywords", "both"]),
                score: z.number().nullable(),
                grade: z.enum(["supports", "partly-supports", "does-not-support"]).nullable(),
              }),
            ),
          }),
        ),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ run_id }) => {
      try {
        const evidence = await api.requirementEvidence(run_id);
        return answer({
          ...evidence,
          requirements: evidence.requirements.map((requirement) => ({
            ...requirement,
            evidence: [...requirement.evidence],
          })),
        });
      } catch (error) {
        return failure(error);
      }
    },
  );
}
