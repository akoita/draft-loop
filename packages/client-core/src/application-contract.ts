/**
 * Bridge contract for job applications inside a workspace (ADR 0010).
 *
 * An application crosses the bridge as a path-free summary: its name, the kind of its job source
 * (never the stored path, URL or text), a derived status, timestamps, content-free counts and
 * ids. The runtime key lists are bound to the interfaces, so adding a field to one without the
 * other is a compile error rather than a validator that silently rejects real payloads.
 */

import {
  type ApplicationJobSourceKind,
  type ApplicationStatus,
  applicationNameMaxLength,
} from "@draft-loop/domain/application";
import type { ChoosableModelProfileEffort } from "@draft-loop/domain/model-profile";

export type { ApplicationJobSourceKind, ApplicationStatus };

export interface ApplicationSummaryView {
  readonly id: string;
  readonly name: string;
  readonly jobSourceKind: ApplicationJobSourceKind;
  readonly status: ApplicationStatus;
  /** True for the application a workspace without created applications is read as. */
  readonly isDefault: boolean;
  /** True for the default application while its workspace has no job text; Home leaves it out. */
  readonly jobMissing?: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly runCount: number;
  readonly briefCount: number;
  readonly exportCount: number;
  /** The newest run, so the review can open on it; null before the first run. */
  readonly latestRunId: string | null;
  /** True when the newest run stopped or ran out of budget, so a new review is the way on. */
  readonly latestRunEnded?: boolean;
  /** When the application was archived; null while it is on the main list. */
  readonly archivedAt: string | null;
  /** The folder it sits in on Home; absent for no folder, or on a host without folders. */
  readonly folderId?: string;
  /** The model pair this application uses instead of the workspace's; null uses the workspace's. */
  readonly modelProfiles: ApplicationModelProfilesView | null;
  /** False only for a default application the person has not named yet. */
  readonly nameChosen: boolean;
  /** A name from the newest brief's role and employer, offered while the name is not chosen. */
  readonly suggestedName: string | null;
  /** The run whose draft the person chose for approval and export; absent uses the latest run. */
  readonly chosenRun?: ApplicationChosenRunView;
  /** The language its documents are written in instead of the workspace's; absent uses that. */
  readonly language?: string;
}

/** The run an application uses, and its number among the runs (oldest = 1). */
export interface ApplicationChosenRunView {
  readonly runId: string;
  readonly runNumber: number;
}

/** The longest reason the application service stores for a chosen run. */
export const maximumChosenRunReasonLength = 500;

/** Exact author and critic model profile references, as the model profile picker names them. */
export interface ApplicationModelProfilesView {
  readonly author: ApplicationModelProfileReferenceView;
  readonly critic: ApplicationModelProfileReferenceView;
}

/** One exact profile, with the reasoning level chosen for it when it is not the profile's own. */
export interface ApplicationModelProfileReferenceView {
  readonly id: string;
  readonly version: number;
  readonly effort?: ChoosableModelProfileEffort | undefined;
}

/** A trimmed application name of 1 to 120 printable characters; `undefined` otherwise. */
export function normalizeApplicationDisplayName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > applicationNameMaxLength) return undefined;
  const clean = [...trimmed].every((character) => character >= " " && character !== "\u007f");
  return clean ? trimmed : undefined;
}
