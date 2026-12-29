import type { ApplicationService } from "@draft-loop/application";
import {
  checkAssistantCv,
  withRunPassageIds,
} from "@draft-loop/application/assistant-cv/cv-draft-check";
import { cvMaterialPage } from "@draft-loop/application/assistant-cv/cv-material-pages";
import {
  type AssistantCv,
  assistantCvCheckSchema,
  assistantCvMaterialIdSchema,
  assistantCvMaterialPageSchema,
  assistantCvSchema,
} from "@draft-loop/schemas/assistant-cv";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { errors, params } from "./application-material-routes.js";
import type { ContentScreeningHooks } from "./content-screening-routes.js";
import { apiError } from "./errors.js";
import { defaultRunStartProfile } from "./run-start-profile.js";

/**
 * A CV the candidate's own assistant writes (#4385): one route hands over the job, the
 * candidate's rules and the career passages, page by page; the other checks the CV by code. No
 * model is called and nothing is saved. Only a deployment with `DRAFT_LOOP_ASSISTANT_CV=on`
 * serves them, because the passages then leave for the assistant's own account.
 */
export interface AssistantCvRoutesOptions {
  readonly service: ApplicationService;
  readonly workspaceRoot: (workspaceId: string) => string;
  readonly screening?: Pick<ContentScreeningHooks, "assertRunMaterialClear">;
}

export const assistantCvMaterialPath =
  "/v1/workspaces/:workspaceId/applications/:applicationId/cv-material";
export const assistantCvCheckPath =
  "/v1/workspaces/:workspaceId/applications/:applicationId/cv-check";

/** A CV with the material it was written from, as the check and a run's start receive it. */
export const writtenCvSchema = z.strictObject({
  material_id: assistantCvMaterialIdSchema,
  cv: assistantCvSchema,
});

class AssistantCvRefusal extends Error {
  constructor(
    readonly status: 404 | 409 | 422,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const refused = (error: unknown, reply: FastifyReply) => {
  if (!(error instanceof AssistantCvRefusal)) throw error;
  return reply.code(error.status).send(apiError(error.code, error.message));
};

/** The material a run on the application's reviewed brief would start from now. */
async function currentMaterial(
  { service, workspaceRoot, screening }: AssistantCvRoutesOptions,
  workspaceId: string,
  applicationId: string,
) {
  const root = workspaceRoot(workspaceId);
  const application = await service.getApplication({ root, applicationId });
  if (application === undefined) {
    throw new AssistantCvRefusal(404, "not_found", "There is no such application.");
  }
  // The newest reviewed brief, as a started run picks it.
  const brief = application.briefs
    .filter(({ status }) => status === "reviewed")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (brief === undefined || service.readCvWritingMaterial === undefined) {
    throw new AssistantCvRefusal(
      409,
      "brief_not_reviewed",
      "The candidate has to review this job's requirements in Redakloop first.",
    );
  }
  const opportunityBrief = { briefId: brief.briefId, version: brief.latestVersion };
  await screening?.assertRunMaterialClear({
    workspaceId,
    workspace: await service.readWorkspace(root),
    opportunityBrief,
  });
  const candidateProfile = await defaultRunStartProfile(service, root);
  const material = await service.readCvWritingMaterial({
    root,
    applicationId,
    opportunityBrief,
    ...(candidateProfile === undefined ? {} : { candidateProfile: { ...candidateProfile } }),
  });
  return { material, opportunityBrief };
}

const materialChanged = () =>
  new AssistantCvRefusal(
    409,
    "cv_material_changed",
    "The job, the rules or the career evidence changed since this CV was written. Read the material again.",
  );

/**
 * The CV a run keeps: checked again against today's material, with the run's own passage ids.
 * Refused lines stop the start, so no review is paid for a CV the check already turned down.
 */
export async function submittedCvForRun(
  options: AssistantCvRoutesOptions,
  workspaceId: string,
  applicationId: string,
  written: { readonly material_id: string; readonly cv: AssistantCv },
  runBrief: { readonly briefId: string; readonly version: number } | undefined,
): Promise<AssistantCv> {
  const { material, opportunityBrief } = await currentMaterial(options, workspaceId, applicationId);
  if (
    material.id !== written.material_id ||
    runBrief?.briefId !== opportunityBrief.briefId ||
    runBrief.version !== opportunityBrief.version
  ) {
    throw materialChanged();
  }
  const { accepted, refused: lines } = checkAssistantCv(material, written.cv);
  if (!accepted) {
    throw new AssistantCvRefusal(
      422,
      "cv_lines_refused",
      `The check refuses ${lines.map(({ line }) => line).join(", ")}. Check the CV and correct them first.`,
    );
  }
  return withRunPassageIds(material, written.cv);
}

/** Answers a refusal of this module; any other error is the caller's. */
export const answerAssistantCvRefusal = refused;

export function registerAssistantCvRoutes(
  parent: FastifyInstance,
  options: AssistantCvRoutesOptions,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();

  app.get(
    assistantCvMaterialPath,
    {
      schema: {
        summary: "Read what a CV for an application is written from",
        description:
          "Gives the candidate's assistant one page of the material a CV run would send its writer: the brief and the job on the first page, and the career passages with their ids across all pages. Sections withheld as sensitive and facts kept out of a CV are left out. Calls no model and saves nothing. Errors: 404 not_found, 409 brief_not_reviewed, material_quarantined or material_unscreened.",
        params,
        querystring: z.strictObject({ page: z.coerce.number().int().min(1).max(100).default(1) }),
        response: { 200: assistantCvMaterialPageSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { workspaceId, applicationId } = request.params;
      try {
        const { material } = await currentMaterial(options, workspaceId, applicationId);
        const page = cvMaterialPage(material, request.query.page);
        if (page === undefined) {
          throw new AssistantCvRefusal(404, "not_found", "The material has no such page.");
        }
        request.log.info(
          { workspaceId, applicationId, page: page.page, pages: page.pages },
          "cv material read",
        );
        return await reply.send(page);
      } catch (error) {
        return refused(error, reply);
      }
    },
  );

  app.post(
    assistantCvCheckPath,
    {
      schema: {
        summary: "Check a CV the candidate's assistant wrote",
        description:
          "Compares every line with the passages it names, by code alone: a figure, date or address no passage holds refuses the line, and what the cited passages do not hold is asked about. `notes` says what is wrong with the CV as a whole. Calls no model, rewrites nothing and saves nothing. Errors: 404 not_found, 409 brief_not_reviewed or cv_material_changed.",
        params,
        body: writtenCvSchema,
        response: { 200: assistantCvCheckSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { workspaceId, applicationId } = request.params;
      try {
        const { material } = await currentMaterial(options, workspaceId, applicationId);
        if (material.id !== request.body.material_id) throw materialChanged();
        const answer = checkAssistantCv(material, request.body.cv);
        request.log.info(
          {
            workspaceId,
            applicationId,
            refused: answer.refused.length,
            questions: answer.questions.length,
            notes: answer.notes.length,
          },
          "assistant cv checked",
        );
        return await reply.send(answer);
      } catch (error) {
        return refused(error, reply);
      }
    },
  );
}
