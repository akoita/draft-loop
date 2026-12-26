import {
  CareerRepositoriesError,
  type CareerRepositoriesService,
} from "@draft-loop/application/career-repositories";
import { GithubReadError } from "@draft-loop/ingestion/github-repository";
import {
  type CareerRepositoriesSettings,
  careerRepositoriesChangeSchema,
  careerRepositorySchema,
  maximumEnabledCareerRepositories,
} from "@draft-loop/schemas/career-repositories";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { apiError, apiErrorSchema } from "./errors.js";

/**
 * The code repositories a person lets Redakloop read for career facts (#4200). No route here
 * calls a model or reads a repository's contents; a search only lists an account's public
 * repositories.
 */
export const careerRepositoriesPath = "/v1/workspaces/:workspaceId/career-repositories";
export const careerRepositoriesSearchPath = `${careerRepositoriesPath}/search`;

export interface CareerRepositoryRoutesOptions {
  readonly repositories: CareerRepositoriesService;
  readonly workspaceRoot: (workspaceId: string) => string;
}

const params = z.strictObject({ workspaceId: z.string().min(1) });

const viewSchema = z
  .object({
    enabled: z.boolean().describe("The main switch. Nothing is read while it is off."),
    logins: z.array(z.string()).describe("The person's GitHub accounts, as their evidence says."),
    repositories: z.array(careerRepositorySchema),
    maximumEnabled: z.number().int().describe("How many repositories can be on at once."),
    searchedAt: z
      .string()
      .nullable()
      .describe("When GitHub was last asked for the account's list."),
  })
  .meta({ id: "CareerRepositories" });

const view = (settings: CareerRepositoriesSettings) => ({
  enabled: settings.enabled,
  logins: settings.logins,
  repositories: settings.repositories,
  maximumEnabled: maximumEnabledCareerRepositories,
  searchedAt: settings.searchedAt ?? null,
});

/** Stands in on a server without the feature: its routes answer that they are not available. */
export class CareerRepositoriesOffError extends Error {
  override readonly name = "CareerRepositoriesOffError";
}

const off = async (): Promise<never> => {
  throw new CareerRepositoriesOffError("Reading repositories is not available on this server.");
};
export const noCareerRepositories: CareerRepositoriesService = {
  view: off,
  search: off,
  change: off,
};

const errors = {
  400: apiErrorSchema,
  404: apiErrorSchema,
  409: apiErrorSchema,
  422: apiErrorSchema,
  502: apiErrorSchema,
  503: apiErrorSchema,
};

function refuse(reply: FastifyReply, error: unknown) {
  if (error instanceof CareerRepositoriesOffError) {
    return reply.code(404).send(apiError("repository_facts_off", error.message));
  }
  if (error instanceof CareerRepositoriesError) {
    const status = { repository_not_found: 404, too_many_repositories: 409 } as const;
    const code = error.code === "invalid_repository_address" ? (422 as const) : status[error.code];
    return reply.code(code).send(apiError(error.code, error.message));
  }
  if (error instanceof GithubReadError) {
    return error.code === "rate-limited"
      ? reply
          .code(503)
          .send(apiError("github_busy", "GitHub asked Redakloop to wait. Try again in an hour."))
      : reply
          .code(502)
          .send(apiError("github_unavailable", "GitHub did not answer. Try again in a minute."));
  }
  throw error;
}

export function registerCareerRepositoryRoutes(
  parent: FastifyInstance,
  options: CareerRepositoryRoutesOptions,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  const { repositories, workspaceRoot } = options;

  app.get(
    careerRepositoriesPath,
    {
      schema: {
        summary: "List the code repositories the career evidence names",
        description:
          "The GitHub repositories named in the career profile and the text sources, with those a search found and the person's switches. A repository starts on only when the evidence names it and its owner is the person's own account; nothing is read while the main switch is off. 404 repository_facts_off on a server without the feature.",
        params,
        response: { 200: viewSchema, ...errors },
      },
    },
    async (request, reply) => {
      try {
        return view(await repositories.view(workspaceRoot(request.params.workspaceId)));
      } catch (error) {
        return refuse(reply, error);
      }
    },
  );

  app.put(
    careerRepositoriesPath,
    {
      schema: {
        summary: "Change which code repositories may be read",
        description: `Turns the main switch or one repository on or off, or adds a repository by its GitHub address, which turns it on. At most ${maximumEnabledCareerRepositories} can be on: 409 too_many_repositories. Answers with the whole list. Only people may call it.`,
        params,
        body: careerRepositoriesChangeSchema,
        response: { 200: viewSchema, ...errors },
      },
    },
    async (request, reply) => {
      try {
        return view(
          await repositories.change(workspaceRoot(request.params.workspaceId), request.body),
        );
      } catch (error) {
        return refuse(reply, error);
      }
    },
  );

  app.post(
    careerRepositoriesSearchPath,
    {
      schema: {
        summary: "Find the person's public repositories on GitHub",
        description:
          "Asks GitHub for the public repositories of the accounts the career evidence says are the person's, and saves the list. Repositories the evidence does not name are listed off, and forks are left out. No model call. 503 github_busy when GitHub limits requests. Only people may call it.",
        params,
        response: { 200: viewSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { workspaceId } = request.params;
      try {
        const found = await repositories.search(workspaceRoot(workspaceId));
        request.log.info(
          {
            workspaceId,
            repositories: found.repositories.length,
            enabled: found.repositories.filter((entry) => entry.enabled).length,
          },
          "career repositories searched",
        );
        return view(found);
      } catch (error) {
        return refuse(reply, error);
      }
    },
  );
}
