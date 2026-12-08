import { plural, t } from "@lingui/core/macro";
import type { WorkspaceActivityEvent, WorkspaceActivityKind } from "./activity-feed-contract.js";
import { assistantName } from "./connected-agents.js";

/** How often a visible tab reads the feed; a tab that comes back reads it at once. */
export const activityPollIntervalMs = 10_000;
/** How often a hidden tab reads the feed when the person turned browser notifications on. */
export const hiddenActivityPollIntervalMs = 60_000;
/** The most notices shown at once; an older one gives way to a newer one. */
export const maxActivityNotices = 4;

export type ActivityNoticeTone = "agent" | "ready" | "problem";

export interface ActivityNotice {
  /** Stable across polls for the same group of events, so React keeps the element. */
  readonly key: string;
  readonly tone: ActivityNoticeTone;
  readonly title: string;
  readonly detail: string | null;
  readonly runId: string | null;
  readonly applicationId: string | null;
}

/** The kinds that change what an open review shows, so the screen reloads it. */
const reviewChangingKinds: ReadonlySet<WorkspaceActivityKind> = new Set([
  "run_revision_requested",
  "run_paused",
  "run_resumed",
  "run_stopped",
  "findings_decided",
  "draft_edited",
  "run_awaiting_approval",
  "run_failed",
]);

/** Whether the events change the run the screen shows, so it reloads it. */
export function activityTouchesRun(
  events: readonly WorkspaceActivityEvent[],
  runId: string | null,
): boolean {
  return (
    runId !== null &&
    events.some((event) => event.runId === runId && reviewChangingKinds.has(event.kind))
  );
}

function actorName(actor: WorkspaceActivityEvent["actor"]): string {
  if (actor.kind === "service") return "Redakloop";
  return actor.clientId === null ? t`An agent` : assistantName(actor.clientId);
}

function actorKey(actor: WorkspaceActivityEvent["actor"]): string {
  return actor.kind === "service" ? "service" : `agent:${actor.clientId ?? ""}`;
}

function title(
  kind: WorkspaceActivityKind,
  actor: WorkspaceActivityEvent["actor"],
  count: number,
): string {
  const agent = actorName(actor);
  switch (kind) {
    case "run_started":
      return t`${agent} started a CV run`;
    case "run_revision_requested":
      return t`${agent} asked for a revision`;
    case "run_paused":
      return t`${agent} paused a CV run`;
    case "run_resumed":
      return t`${agent} resumed a CV run`;
    case "run_stopped":
      return actor.kind === "service"
        ? t`A CV run reached its budget`
        : t`${agent} stopped a CV run`;
    case "findings_decided":
      return plural(count, {
        one: `${agent} decided # finding`,
        other: `${agent} decided # findings`,
      });
    case "draft_edited":
      return plural(count, {
        one: `${agent} edited # draft block`,
        other: `${agent} edited # draft blocks`,
      });
    case "run_awaiting_approval":
      return t`A CV is ready for your review`;
    case "run_failed":
      return t`A CV run stopped on an error`;
    case "application_added":
      return t`${agent} added a job`;
    case "material_drafted":
      return t`${agent} drafted application material`;
  }
}

function detail(kind: WorkspaceActivityKind, name: string | null): string | null {
  switch (kind) {
    case "run_awaiting_approval":
      return name === null
        ? t`Your turn: review the findings, then approve.`
        : t`${name}. Your turn: review the findings, then approve.`;
    case "run_failed":
      return name === null
        ? t`It will not recover on its own. Open it to see why.`
        : t`${name}. It will not recover on its own. Open it to see why.`;
    default:
      return name;
  }
}

function tone(event: WorkspaceActivityEvent): ActivityNoticeTone {
  if (event.kind === "run_failed") return "problem";
  if (event.kind === "run_awaiting_approval") return "ready";
  if (event.kind === "run_stopped" && event.actor.kind === "service") return "problem";
  return "agent";
}

/**
 * The notices a batch of events gives: one per kind, run or application and actor, so ten
 * finding decisions read as one notice that counts them. `applicationName` names an application
 * from the screen's list, and `applicationOfRun` finds the application of a run the event did not
 * name; both answer null when the screen does not know.
 */
export function activityNotices(
  events: readonly WorkspaceActivityEvent[],
  lookups: {
    readonly applicationName: (applicationId: string) => string | null;
    readonly applicationOfRun: (runId: string) => string | null;
  },
): readonly ActivityNotice[] {
  const groups = new Map<string, { event: WorkspaceActivityEvent; count: number }>();
  for (const event of events) {
    const subject = event.runId ?? event.applicationId ?? "";
    const key = `${event.kind}|${subject}|${actorKey(event.actor)}`;
    const held = groups.get(key);
    if (held === undefined) groups.set(key, { event, count: 1 });
    else groups.set(key, { event, count: held.count + 1 });
  }
  return [...groups.entries()].map(([key, { event, count }]) => {
    const applicationId =
      event.applicationId ?? (event.runId === null ? null : lookups.applicationOfRun(event.runId));
    const application = applicationId === null ? null : lookups.applicationName(applicationId);
    return {
      key: `${key}|${event.sequence}`,
      tone: tone(event),
      title: title(event.kind, event.actor, count),
      detail: detail(event.kind, application),
      runId: event.runId,
      applicationId,
    };
  });
}

/**
 * The notices worth a toast: one about the run whose review is on screen says nothing new, since
 * the review itself reloads and shows the change. `shownRunId` is null when no review is in sight.
 */
export function noticesToShow(
  notices: readonly ActivityNotice[],
  shownRunId: string | null,
): readonly ActivityNotice[] {
  if (shownRunId === null) return notices;
  return notices.filter((notice) => notice.runId !== shownRunId);
}

/** Adds the new notices at the top and keeps at most `maxActivityNotices`. */
export function withNotices(
  shown: readonly ActivityNotice[],
  added: readonly ActivityNotice[],
): readonly ActivityNotice[] {
  return [...[...added].reverse(), ...shown].slice(0, maxActivityNotices);
}
