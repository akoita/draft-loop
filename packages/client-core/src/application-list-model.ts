/**
 * The applications list's labels, order and filters: what Home shows for each application, shared
 * by the web and the phone app (#3357).
 */
import { t } from "@lingui/core/macro";
import type { ApplicationStatus, ApplicationSummaryView } from "./application-contract.js";
import { countedNouns } from "./counted-nouns.js";

export type HomeTone = "ready" | "attention" | "error" | "neutral" | "progress";

export type HomeApplicationsState =
  | { readonly status: "loading" }
  | { readonly status: "unavailable" }
  | { readonly status: "ready"; readonly applications: readonly ApplicationSummaryView[] };

const applicationStatusLabels = (): Readonly<Record<ApplicationStatus, string>> => ({
  collecting: t`Collecting inputs`,
  drafting: t`Drafting`,
  "in-review": t`In review`,
  approved: t`Approved`,
  exported: t`Exported`,
});

export function applicationStatusLabel(status: ApplicationStatus): string {
  return applicationStatusLabels()[status];
}

/** The chip of the application whose review is running, in place of its saved status. */
export const applicationRunningLabel = () => t`Review running`;

export function applicationStatusTone(status: ApplicationStatus): HomeTone {
  switch (status) {
    case "exported":
    case "approved":
      return "ready";
    case "in-review":
      return "attention";
    case "collecting":
    case "drafting":
      return "neutral";
  }
}

/**
 * "No requirements yet" on the card of an application that never got requirements, such as one
 * whose job page could not be read (#2942); null once a brief or a run exists.
 */
export function applicationRequirementsText(
  application: Pick<ApplicationSummaryView, "briefCount" | "runCount" | "isDefault">,
): string | null {
  if (application.isDefault || application.briefCount > 0 || application.runCount > 0) return null;
  return t`No requirements yet`;
}

export function applicationRunText(runCount: number): string {
  return runCount === 0 ? t`No runs yet` : countedNouns.run(runCount);
}

/**
 * "Using Run 2" when the person chose an earlier run's draft for approval and export; null when
 * the application uses its latest run, as it does by default.
 */
/**
 * The run opening the application shows: the chosen run when it is not the latest, so the card's
 * "Using Run N" matches what opens; undefined opens the latest run.
 */
export function applicationRunToOpen(
  application: Pick<ApplicationSummaryView, "chosenRun" | "latestRunId">,
): string | undefined {
  const chosen = application.chosenRun;
  return chosen === undefined || chosen.runId === application.latestRunId
    ? undefined
    : chosen.runId;
}

export function applicationChosenRunText(
  application: Pick<ApplicationSummaryView, "chosenRun" | "latestRunId">,
): string | null {
  const chosen = application.chosenRun;
  if (chosen === undefined || chosen.runId === application.latestRunId) return null;
  return t`Using Run ${chosen.runNumber}`;
}

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

/** "Last activity …" in words a person uses; the exact time stays available as a tooltip. */
export function applicationActivityText(updatedAt: string, now: Date): string {
  const time = Date.parse(updatedAt);
  // An application with no recorded time reads the epoch, e.g. a hosted default application
  // before its first run.
  if (!Number.isFinite(time) || time <= 0) return t`Last activity unknown`;
  const elapsed = now.getTime() - time;
  if (elapsed < minute) return t`Last activity just now`;
  if (elapsed < hour)
    return t`Last activity ${countedNouns.minute(Math.floor(elapsed / minute))} ago`;
  if (elapsed < day) return t`Last activity ${countedNouns.hour(Math.floor(elapsed / hour))} ago`;
  if (elapsed < 30 * day)
    return t`Last activity ${countedNouns.day(Math.floor(elapsed / day))} ago`;
  return t`Last activity on ${new Date(updatedAt).toISOString().slice(0, 10)}`;
}

/** Most recent activity first; the order is otherwise stable. */
export function applicationsByActivity(
  applications: readonly ApplicationSummaryView[],
): readonly ApplicationSummaryView[] {
  return applications
    .map((application, index) => ({ application, index }))
    .sort(
      (left, right) =>
        Date.parse(right.application.updatedAt) - Date.parse(left.application.updatedAt) ||
        left.index - right.index,
    )
    .map((entry) => entry.application);
}

/**
 * The applications Home lists: the default one stays out while its workspace has no job text and
 * it has no runs, as in a new hosted workspace, where it would be an empty card.
 */
export function homeApplications(
  applications: readonly ApplicationSummaryView[],
): readonly ApplicationSummaryView[] {
  return applications.filter(
    (application) =>
      !(application.isDefault && application.jobMissing === true && application.runCount === 0),
  );
}

/** True when the list holds nothing but the application a workspace is always read as. */
export function onlyDefaultApplication(applications: readonly ApplicationSummaryView[]): boolean {
  return applications.every((application) => application.isDefault);
}
