/**
 * Bridge contract for the workspace activity feed (#3560): what an agent or the service did to the
 * workspace's runs after a cursor, so the screen can tell the person and refresh. Ids and kinds
 * only cross the bridge, never material.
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

export interface WorkspaceActivityEvent {
  readonly sequence: number;
  readonly kind: WorkspaceActivityKind;
  /**
   * An agent (with its assistant's client id when it signed in as one), the service, or the person
   * through their own session in another tab or device (#3776).
   */
  readonly actor:
    | { readonly kind: "agent"; readonly clientId: string | null }
    | { readonly kind: "service" }
    | { readonly kind: "person" };
  readonly runId: string | null;
  readonly applicationId: string | null;
  readonly createdAt: string;
}

export interface WorkspaceActivityReadInput {
  readonly workspaceId: string;
  /** The cursor from the previous read; null to start from now. */
  readonly after: number | null;
}

export interface WorkspaceActivityReadResult {
  readonly events: readonly WorkspaceActivityEvent[];
  readonly cursor: number;
}

type Raw = Readonly<Record<string, unknown>>;

const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u;
const clientPattern = /^[\x21-\x7e]{1,256}$/u;

function record(value: unknown): Raw | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Raw)
    : undefined;
}

function onlyKeys(value: Raw, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function cursor(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function optionalIdentifier(value: unknown): string | null | undefined {
  if (value === null) return null;
  return typeof value === "string" && identifierPattern.test(value) ? value : undefined;
}

export function validateWorkspaceActivityReadInput(
  value: unknown,
): WorkspaceActivityReadInput | undefined {
  const raw = record(value);
  if (raw === undefined || !onlyKeys(raw, ["workspaceId", "after"])) return undefined;
  const workspaceId = optionalIdentifier(raw.workspaceId);
  const after = raw.after === null ? null : cursor(raw.after);
  return typeof workspaceId !== "string" || after === undefined
    ? undefined
    : { workspaceId, after };
}

function normalizeEvent(value: unknown): WorkspaceActivityEvent | undefined {
  const raw = record(value);
  if (raw === undefined) return undefined;
  const sequence = cursor(raw.sequence);
  const kind = (workspaceActivityKinds as readonly unknown[]).includes(raw.kind)
    ? (raw.kind as WorkspaceActivityKind)
    : undefined;
  const runId = optionalIdentifier(raw.runId);
  const applicationId = optionalIdentifier(raw.applicationId);
  const actor = record(raw.actor);
  const createdAt = typeof raw.createdAt === "string" ? raw.createdAt : undefined;
  if (
    sequence === undefined ||
    kind === undefined ||
    runId === undefined ||
    applicationId === undefined ||
    actor === undefined ||
    createdAt === undefined
  ) {
    return undefined;
  }
  let normalizedActor: WorkspaceActivityEvent["actor"];
  if (actor.kind === "service") normalizedActor = { kind: "service" };
  else if (actor.kind === "person") normalizedActor = { kind: "person" };
  else if (actor.kind === "agent") {
    const clientId = actor.clientId;
    if (clientId !== null && (typeof clientId !== "string" || !clientPattern.test(clientId))) {
      return undefined;
    }
    normalizedActor = { kind: "agent", clientId };
  } else return undefined;
  return { sequence, kind, actor: normalizedActor, runId, applicationId, createdAt };
}

export function normalizeWorkspaceActivityReadResult(
  value: unknown,
): WorkspaceActivityReadResult | undefined {
  const raw = record(value);
  if (raw === undefined || !Array.isArray(raw.events)) return undefined;
  const next = cursor(raw.cursor);
  if (next === undefined) return undefined;
  const events: WorkspaceActivityEvent[] = [];
  // An event of a kind this screen does not know yet is skipped, not a failure.
  for (const event of raw.events) {
    const normalized = normalizeEvent(event);
    if (normalized !== undefined) events.push(normalized);
  }
  return { events, cursor: next };
}
