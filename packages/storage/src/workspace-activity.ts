/**
 * Workspace activity (#3559): a short, content-free feed of what an agent, the worker or the person
 * in another tab or device did to a workspace's runs, so an open web tab can tell the person and
 * refresh without a reload. An event
 * holds ids, a kind and who acted, never candidate material. Events older than
 * `workspaceActivityRetentionMs` are dropped as new ones arrive. This module holds the port and an
 * in-memory implementation for tests and single-process stacks; Postgres implements it too.
 */

export const workspaceActivityKinds = [
  "run_started",
  "run_revision_requested",
  "run_paused",
  "run_resumed",
  "run_stopped",
  "findings_decided",
  "draft_edited",
  "run_awaiting_approval",
  "run_failed",
  "application_added",
  "material_drafted",
] as const;

export type WorkspaceActivityKind = (typeof workspaceActivityKinds)[number];

/**
 * Who acted: an agent through its token or assistant connection, the worker on its own, or the
 * person through their own signed-in session (another tab or device, #3776).
 */
export type WorkspaceActivityActor =
  | { readonly kind: "agent"; readonly clientId: string | null }
  | { readonly kind: "service" }
  | { readonly kind: "person" };

export interface WorkspaceActivityInput {
  readonly workspaceId: string;
  readonly kind: WorkspaceActivityKind;
  readonly actor: WorkspaceActivityActor;
  readonly runId: string | null;
  readonly applicationId: string | null;
}

export interface WorkspaceActivityEvent extends WorkspaceActivityInput {
  /** Increases with each event of the tenant; the feed's cursor. */
  readonly sequence: number;
  readonly createdAt: string;
}

export interface WorkspaceActivityPage {
  readonly events: readonly WorkspaceActivityEvent[];
  /** The cursor to ask from next time: the last event's sequence, or the one asked from. */
  readonly cursor: number;
}

export interface WorkspaceActivityStore {
  append(event: WorkspaceActivityInput): Promise<void>;
  /**
   * The workspace's events after `after`, oldest first, at most `limit`. With `after` null, no
   * events and the newest sequence as the cursor, so a tab that just opened starts from now.
   */
  listAfter(
    workspaceId: string,
    after: number | null,
    limit: number,
  ): Promise<WorkspaceActivityPage>;
}

export const workspaceActivityRetentionMs = 7 * 24 * 60 * 60_000;
export const workspaceActivityPageLimit = 100;

export class WorkspaceActivityStoreError extends Error {
  readonly code = "invalid_activity";

  constructor(reason: string) {
    super(`The workspace activity event is malformed: ${reason}.`);
    this.name = "WorkspaceActivityStoreError";
  }
}

const idPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u;
const clientPattern = /^[\x21-\x7e]{1,256}$/u;

export function isWorkspaceActivityKind(value: unknown): value is WorkspaceActivityKind {
  return (workspaceActivityKinds as readonly unknown[]).includes(value);
}

/** Checks an event before it is stored and returns a copy holding only the known fields. */
export function requireWorkspaceActivityInput(
  input: WorkspaceActivityInput,
): WorkspaceActivityInput {
  const fail = (reason: string): never => {
    throw new WorkspaceActivityStoreError(reason);
  };
  if (typeof input.workspaceId !== "string" || !idPattern.test(input.workspaceId)) {
    fail("workspace id");
  }
  if (!isWorkspaceActivityKind(input.kind)) fail("kind");
  if (input.runId !== null && (typeof input.runId !== "string" || !idPattern.test(input.runId))) {
    fail("run id");
  }
  if (
    input.applicationId !== null &&
    (typeof input.applicationId !== "string" || !idPattern.test(input.applicationId))
  ) {
    fail("application id");
  }
  const actor = input.actor;
  if (actor?.kind === "service") {
    return { ...pick(input), actor: { kind: "service" } };
  }
  if (actor?.kind === "person") {
    return { ...pick(input), actor: { kind: "person" } };
  }
  if (actor?.kind !== "agent") fail("actor");
  const clientId = (actor as { readonly clientId: string | null }).clientId;
  if (clientId !== null && (typeof clientId !== "string" || !clientPattern.test(clientId))) {
    fail("actor client");
  }
  return { ...pick(input), actor: { kind: "agent", clientId } };
}

function pick(input: WorkspaceActivityInput) {
  return {
    workspaceId: input.workspaceId,
    kind: input.kind,
    runId: input.runId,
    applicationId: input.applicationId,
  };
}

/** Workspace activity in memory, for tests and single-process stacks. */
export function createMemoryWorkspaceActivityStore(
  options: { readonly now?: () => number } = {},
): WorkspaceActivityStore {
  const now = options.now ?? Date.now;
  let events: WorkspaceActivityEvent[] = [];
  let sequence = 0;
  return {
    append: async (input) => {
      const event = requireWorkspaceActivityInput(input);
      const at = now();
      events = events.filter(
        (held) => at - Date.parse(held.createdAt) < workspaceActivityRetentionMs,
      );
      sequence += 1;
      events.push({ ...event, sequence, createdAt: new Date(at).toISOString() });
    },
    listAfter: async (workspaceId, after, limit) => {
      if (after === null) return { events: [], cursor: sequence };
      const found = events
        .filter((event) => event.workspaceId === workspaceId && event.sequence > after)
        .slice(0, Math.max(0, limit));
      return { events: found, cursor: found.at(-1)?.sequence ?? after };
    },
  };
}
