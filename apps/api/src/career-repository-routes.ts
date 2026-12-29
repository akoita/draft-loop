import {
  CareerRepositoriesError,
  type CareerRepositoriesService,
  type CareerRepositoriesView,
} from "@draft-loop/application/career-repositories";
import { GithubReadError } from "@draft-loop/ingestion/github-repository";
import {
  type CareerRepositoriesSettings,
  careerRepositoriesChangeSchema,
  careerRepositoryMonthlyCapUsd,
  careerRepositoryNameSchema,
  careerRepositoryReadCapUsd,
  careerRepositoryReadingVersion,
  careerRepositorySchema,
  careerRepositoryUpdateDays,
  maximumEnabledCareerRepositories,
} from "@draft-loop/schemas/career-repositories";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { apiError, apiErrorSchema } from "./errors.js";
import { previewSchema } from "./preview-schema.js";

/**
 * The code repositories a person lets Redakloop read for career facts (#4200). No route here
 * calls a model or reads a repository's contents: a search only lists an account's public
 * repositories, and a read is queued for the worker.
 */
export const careerRepositoriesPath = "/v1/workspaces/:workspaceId/career-repositories";
export const careerRepositoriesSearchPath = `${careerRepositoriesPath}/search`;
export const careerRepositoryReadsPath = `${careerRepositoriesPath}/reads`;
export const careerRepositoryRemovalPath = `${careerRepositoriesPath}/facts-removal`;

/** The list a person manages, with the worker's reads and the undo of what they added (#4201). */
export interface CareerRepositories extends CareerRepositoriesService {
  /** Queues the reads asked for in the workspace, for the worker. */
  readonly queueReads: (workspaceId: string) => Promise<void>;
  /** Takes a repository's facts out of the profile; resolves to how many left. */
  readonly removeFacts: (root: string, name: string) => Promise<number>;
  /** Whether the worker checks the repositories daily for new work (#4213). */
  readonly watched?: boolean;
  /** Set while only listed organisations see the feature. */
  readonly preview?: true;
}

export interface CareerRepositoryRoutesOptions {
  readonly repositories: CareerRepositories;
  readonly workspaceRoot: (workspaceId: string) => string;
}

const params = z.strictObject({ workspaceId: z.string().min(1) });
const nameBody = z.strictObject({ name: careerRepositoryNameSchema });
const readsBody = z.union([
  nameBody,
  z.strictObject({
    names: z
      .array(careerRepositoryNameSchema)
      .min(1)
      .max(maximumEnabledCareerRepositories)
      .describe("Several repositories, read one after the other."),
  }),
]);

/** What a repository's reads added, in place of the keys that find it again. */
const repositoryView = careerRepositorySchema
  .omit({ factKeys: true, readCommit: true, readAt: true, readingVersion: true })
  .extend({
    facts: z
      .array(
        z.object({
          text: z.string(),
          field: z
            .string()
            .describe(
              "What it is about: name, description, contribution, result, architecture, technology, feature or practice.",
            ),
        }),
      )
      .describe("The facts its reads added to the profile."),
    betterReading: z
      .boolean()
      .describe(
        "Whether its facts come from an earlier way of reading. The next read then reads everything again and replaces them.",
      ),
  });

const viewSchema = z
  .object({
    enabled: z.boolean().describe("The main switch. Nothing is read while it is off."),
    logins: z.array(z.string()).describe("The person's GitHub accounts, as their evidence says."),
    repositories: z.array(repositoryView),
    maximumEnabled: z.number().int().describe("How many repositories can be on at once."),
    searchedAt: z
      .string()
      .nullable()
      .describe("When GitHub was last asked for the account's list."),
    monthLimitReached: z
      .boolean()
      .describe("Whether this month's reads reached their limit, so none is made until the next."),
    watched: z
      .boolean()
      .describe(
        `Whether new work is noticed by itself: a daily check, and a read once the last one is ${careerRepositoryUpdateDays} days old.`,
      ),
    preview: previewSchema,
  })
  .meta({ id: "CareerRepositories" });

const listView = ({ settings, facts }: CareerRepositoriesView, watched: boolean) => ({
  enabled: settings.enabled,
  logins: settings.logins,
  repositories: settings.repositories.map(
    ({ factKeys: _, readCommit, readAt: __, readingVersion, ...entry }) => ({
      ...entry,
      facts: [...(facts.get(entry.name) ?? [])],
      betterReading: readCommit !== undefined && readingVersion !== careerRepositoryReadingVersion,
    }),
  ),
  maximumEnabled: maximumEnabledCareerRepositories,
  searchedAt: settings.searchedAt ?? null,
  monthLimitReached:
    settings.spend?.month === new Date().toISOString().slice(0, 7) &&
    settings.spend.usd >= careerRepositoryMonthlyCapUsd,
  watched,
});

/** Stands in on a server without the feature: its routes answer that they are not available. */
export class CareerRepositoriesOffError extends Error {
  override readonly name = "CareerRepositoriesOffError";
}

const off = async (): Promise<never> => {
  throw new CareerRepositoriesOffError("Reading repositories is not available on this server.");
};
export const noCareerRepositories: CareerRepositories = {
  view: off,
  describe: off,
  requestReads: off,
  queueReads: off,
  removeFacts: off,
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
    const status = {
      repository_not_found: 404,
      too_many_repositories: 409,
      reading_off: 409,
    } as const;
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
  const view = (list: CareerRepositoriesView) => ({
    ...listView(list, repositories.watched === true),
    ...(repositories.preview === true ? { preview: true as const } : {}),
  });

  /** Wakes the worker when a repository waits to be read. */
  const queueAsked = async (workspaceId: string, settings: CareerRepositoriesSettings) => {
    if (settings.repositories.some(({ requestedAt }) => requestedAt !== undefined)) {
      await repositories.queueReads(workspaceId);
    }
  };

  app.post(
    careerRepositoryReadsPath,
    {
      schema: {
        summary: "Read code repositories for career facts now",
        description: `Queues one read of a repository that is on, or of each one in names. The worker reads its documentation, package files, releases and merged pull requests, never source code, and makes a few model calls, together capped at US$${careerRepositoryReadCapUsd} a read and US$${careerRepositoryMonthlyCapUsd} a workspace each month. A repository without a new commit costs nothing, and a later read takes only what is new. The facts enter the newest career profile by themselves; lastRead says how the read ended. 409 reading_off while the main switch or one of the repositories is off, and nothing is queued then. Only people may call it.`,
        params,
        body: readsBody,
        response: { 200: viewSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { workspaceId } = request.params;
      const root = workspaceRoot(workspaceId);
      const names = "names" in request.body ? request.body.names : [request.body.name];
      try {
        await queueAsked(workspaceId, await repositories.requestReads(root, names));
        return view(await repositories.describe(root));
      } catch (error) {
        return refuse(reply, error);
      }
    },
  );

  app.post(
    careerRepositoryRemovalPath,
    {
      schema: {
        summary: "Remove the facts a code repository added",
        description:
          "Takes every fact this repository's reads added out of the career profile, as one new profile version, and remembers them so no later read adds them again. The repository's switch stays as it is. Only people may call it.",
        params,
        body: nameBody,
        response: { 200: viewSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { workspaceId } = request.params;
      const root = workspaceRoot(workspaceId);
      try {
        const removed = await repositories.removeFacts(root, request.body.name);
        request.log.info({ workspaceId, removed }, "repository facts removed");
        return view(await repositories.describe(root));
      } catch (error) {
        return refuse(reply, error);
      }
    },
  );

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
        return view(await repositories.describe(workspaceRoot(request.params.workspaceId)));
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
        const { workspaceId } = request.params;
        const root = workspaceRoot(workspaceId);
        await queueAsked(workspaceId, await repositories.change(root, request.body));
        return view(await repositories.describe(root));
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
        await queueAsked(workspaceId, found);
        return view(await repositories.describe(workspaceRoot(workspaceId)));
      } catch (error) {
        return refuse(reply, error);
      }
    },
  );
}
