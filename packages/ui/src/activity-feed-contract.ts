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
