import type { ApplicationService } from "@draft-loop/application";
import {
  type WorkspaceActivityEvent,
  type WorkspaceActivityKind,
  type WorkspaceActivityStore,
  workspaceActivityKinds,
  workspaceActivityPageLimit,
} from "@draft-loop/storage/workspace-activity";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";

import { apiErrorSchema } from "./errors.js";

/** The workspace activity of the tenant a request acts in; none when it has no tenant. */
export type WorkspaceActivityFor = (request: FastifyRequest) => WorkspaceActivityStore | undefined;

export interface WorkspaceActivityRoutesOptions {
  readonly service: Pick<ApplicationService, "readWorkspace">;
  readonly workspaceRoot: (workspaceId: string) => string;
  readonly activityFor: WorkspaceActivityFor;
  /** Logs an event that could not be saved; the agent's request has already succeeded. */
  readonly onRecordError?: (error: unknown) => void;
}

/**
 * The store a request reads and writes: the one fixed store, or its tenant's (a member's, else the
 * owner tenant's). Undefined when neither is configured, so the feed is not served.
 */
export function workspaceActivityResolver(
  fixed: WorkspaceActivityStore | undefined,
  forTenant: ((tenantId: string) => WorkspaceActivityStore) | undefined,
  ownerTenantId: string | undefined,
): WorkspaceActivityFor | undefined {
  if (fixed !== undefined) return () => fixed;
  if (forTenant === undefined) return undefined;
  return (request) => {
    const tenantId = request.caller?.kind === "member" ? request.caller.tenantId : ownerTenantId;
    return tenantId === undefined ? undefined : forTenant(tenantId);
  };
}

export const workspaceActivityPath = "/v1/workspaces/:workspaceId/activity";

const workspace = "/v1/workspaces/:workspaceId";

/**
 * The routes that change a run or add work, keyed as Fastify names a route, and the event each
 * success records, whether an agent or the person's own session called it. A read records nothing.
 */
export const agentActivityRoutes: Readonly<Record<string, WorkspaceActivityKind>> = {
  [`POST ${workspace}/runs`]: "run_started",
  [`POST ${workspace}/runs/:runId/revision`]: "run_revision_requested",
  [`POST ${workspace}/runs/:runId/pause`]: "run_paused",
  [`POST ${workspace}/runs/:runId/resume`]: "run_resumed",
  [`POST ${workspace}/runs/:runId/stop`]: "run_stopped",
  // The run waits for approval again, on its last checked version (#3690).
  [`POST ${workspace}/runs/:runId/return-to-checked`]: "run_awaiting_approval",
  [`PUT ${workspace}/runs/:runId/findings/:findingId/decision`]: "findings_decided",
  [`PUT ${workspace}/runs/:runId/edits/:blockId`]: "draft_edited",
  [`POST ${workspace}/applications`]: "application_added",
  [`POST ${workspace}/applications/:applicationId/material`]: "material_drafted",
};

const identifier = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u, "must be a safe identifier");

const params = z.strictObject({ workspaceId: identifier });
const query = z.strictObject({
  after: z.coerce
    .number()
    .int()
    .min(0)
    .optional()
    .describe("The cursor from the previous answer. Without it, no events and the current cursor."),
});

export const workspaceActivityEventSchema = z
  .object({
    sequence: z.number().int(),
    kind: z.enum(workspaceActivityKinds),
    actor: z
      .object({
        kind: z.enum(["agent", "service", "person"]),
        client_id: z
          .string()
          .nullable()
          .describe(
            "The assistant's client for an assistant's sign-in; null for a token or the service.",
          ),
      })
      .describe(
        "Who acted: an agent, the service on its own, or the person in another tab or device.",
      ),
    run_id: z.string().nullable(),
    application_id: z.string().nullable(),
    created_at: z.string(),
  })
  .meta({ id: "WorkspaceActivityEvent" });

export function workspaceActivityView(event: WorkspaceActivityEvent) {
  return {
    sequence: event.sequence,
    kind: event.kind,
    actor: {
      kind: event.actor.kind,
      client_id: event.actor.kind === "agent" ? event.actor.clientId : null,
    },
    run_id: event.runId,
    application_id: event.applicationId,
    created_at: event.createdAt,
  };
}

function routeKey(request: FastifyRequest): string {
  return `${request.method} ${request.routeOptions.url ?? ""}`;
}

function stringField(value: unknown, field: string): string | null {
  if (typeof value !== "object" || value === null) return null;
  const found = (value as Record<string, unknown>)[field];
  return typeof found === "string" && found.length > 0 ? found : null;
}

/** The run and application a successful request acted on, from its path, body and answer. */
function subjectOf(
  request: FastifyRequest,
  kind: WorkspaceActivityKind,
  payload: unknown,
): { readonly runId: string | null; readonly applicationId: string | null } {
  const params = request.params;
  let answer: unknown;
  if (typeof payload === "string") {
    try {
      answer = JSON.parse(payload);
    } catch {
      answer = undefined;
    }
  }
  const runId =
    stringField(params, "runId") ?? (kind === "run_started" ? stringField(answer, "runId") : null);
  const applicationId =
    stringField(params, "applicationId") ??
    (kind === "run_started" ? stringField(request.body, "applicationId") : null) ??
    (kind === "application_added" ? stringField(answer, "id") : null);
  return { runId, applicationId };
}

/**
 * The workspace activity feed (#3559): what an agent, the worker or the person's own session did to
 * the workspace's runs, after a cursor, so an open web tab can tell the person and refresh. Events
 * are ids and kinds, never material. People read it; an agent's token never reaches this route.
 *
 * Every successful request on a route in `agentActivityRoutes` records one event: an agent's with
 * its client, the person's own as `person` (#3776), so a run started in one tab shows in the
 * others. A failure to save it is logged and never changes the answer.
 */
export function registerWorkspaceActivityRoutes(
  parent: FastifyInstance,
  options: WorkspaceActivityRoutesOptions,
): void {
  const app = parent.withTypeProvider<ZodTypeProvider>();
  app.get(
    workspaceActivityPath,
    {
      schema: {
        summary: "Read the workspace's recent activity",
        description:
          "What an agent, the service or the person's own session did to the workspace's runs after the cursor, oldest first, at most 100 events: a run started, paused, resumed, stopped or sent back for revision, findings decided, a draft block edited, a job or material added, a run waiting for approval or failed. Ids and kinds only, never material. Without `after`, no events and the cursor to ask from next. Events are kept seven days.",
        params,
        querystring: query,
        response: {
          200: z.object({
            events: z.array(workspaceActivityEventSchema),
            cursor: z.number().int().describe("Pass it as `after` next time."),
          }),
          400: apiErrorSchema,
          404: apiErrorSchema,
        },
      },
    },
    async (request) => {
      const { workspaceId } = request.params;
      // Refuses a workspace that is not the caller's before any event is read.
      await options.service.readWorkspace(options.workspaceRoot(workspaceId));
      const store = options.activityFor(request);
      if (store === undefined) throw new Error("The request has no tenant to read activity for.");
      const page = await store.listAfter(
        workspaceId,
        request.query.after ?? null,
        workspaceActivityPageLimit,
      );
      return { events: page.events.map(workspaceActivityView), cursor: page.cursor };
    },
  );

  parent.addHook("onSend", async (request, reply, payload) => {
    if (reply.statusCode < 200 || reply.statusCode >= 300) return payload;
    const kind = agentActivityRoutes[routeKey(request)];
    if (kind === undefined) return payload;
    const workspaceId = stringField(request.params, "workspaceId");
    const store = options.activityFor(request);
    if (workspaceId === null || store === undefined) return payload;
    const subject = subjectOf(request, kind, payload);
    const agent = request.agentToken;
    // Saved before the answer leaves, since Cloud Run may pause the instance after it; a failure
    // is logged and never changes the answer.
    try {
      await store.append({
        workspaceId,
        kind,
        actor:
          agent === undefined
            ? { kind: "person" }
            : { kind: "agent", clientId: agent.clientId ?? null },
        ...subject,
      });
    } catch (error) {
      options.onRecordError?.(error);
    }
    return payload;
  });
}
