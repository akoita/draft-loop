import type { HomeTone } from "@draft-loop/client-core/application-list-model";
import { t } from "@lingui/core/macro";
/**
 * Pure model for the Home dashboard, the landing page of an open workspace (ADR 0010).
 *
 * Home summarizes what a workspace holds once for the candidate (career profile, career evidence)
 * and lists the applications inside it. This module holds the navigation state and the wording
 * for each state, so the components stay thin and the states are testable without a DOM.
 */
import type { ApplicationStatus, ApplicationSummaryView } from "./application-contract.js";
import {
  type CareerEvidenceStatus,
  careerEvidenceReadinessText,
  careerEvidenceSourcesText,
} from "./career-evidence.js";
import { countedNouns } from "./counted-nouns.js";
import type { HostProfileCapabilities } from "./native.js";
import { projectCanonicalCandidateProfileOutcome } from "./profile-outcome.js";

/** What the workspace window shows: a page of the menu, or one application. */
export type WorkspaceView =
  | { readonly kind: "home" }
  | { readonly kind: "applications" }
  | { readonly kind: "settings" }
  | { readonly kind: "evidence" }
  | { readonly kind: "profile" }
  | {
      readonly kind: "application";
      readonly applicationId: string;
      /** Shown as the current screen while the application is open. */
      readonly name: string;
    };

export const homeView: WorkspaceView = Object.freeze({ kind: "home" });
export const applicationsView: WorkspaceView = Object.freeze({ kind: "applications" });
export const settingsView: WorkspaceView = Object.freeze({ kind: "settings" });
export const evidenceView: WorkspaceView = Object.freeze({ kind: "evidence" });
export const profileView: WorkspaceView = Object.freeze({ kind: "profile" });

export function applicationView(applicationId: string, name: string): WorkspaceView {
  return { kind: "application", applicationId, name };
}

/** Opening or creating a workspace never resumes the last review: it lands on Home. */
export function workspaceEntryView(): WorkspaceView {
  return homeView;
}

export function isHomeView(view: WorkspaceView): boolean {
  return view.kind === "home";
}

// -- Career profile --------------------------------------------------------------------------

/** The latest saved profile version of the workspace, as Home reports it. */
export type HomeProfileStatus =
  | { readonly kind: "loading" }
  /** The host offers no profile workflow (browser or fixture). */
  | { readonly kind: "unsupported" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "none" }
  | { readonly kind: "draft"; readonly version: number }
  | { readonly kind: "failed"; readonly version: number }
  | { readonly kind: "reviewed"; readonly version: number };

export interface HomeStatusPresentation {
  readonly chip: string;
  readonly tone: HomeTone;
  readonly description: string;
  /** The label of the one action that moves the profile forward. */
  readonly action: string;
}

export function profileStatusPresentation(status: HomeProfileStatus): HomeStatusPresentation {
  switch (status.kind) {
    case "loading":
      return {
        chip: t`Checking`,
        tone: "neutral",
        description: t`Reading the saved career profile…`,
        action: t`Open profile`,
      };
    case "unsupported":
      return {
        chip: t`Unavailable`,
        tone: "neutral",
        description: t`This version of Redakloop cannot manage a career profile.`,
        action: t`Open profile`,
      };
    case "unavailable":
      return {
        chip: t`Unavailable`,
        tone: "error",
        description: t`The saved career profile could not be read. Open it to try again.`,
        action: t`Open profile`,
      };
    case "none":
      return {
        chip: t`Not yet generated`,
        tone: "attention",
        description: t`Generate your career profile once from your career evidence. Every application reuses it.`,
        action: t`Generate profile`,
      };
    case "draft":
      return {
        chip: t`Draft`,
        tone: "attention",
        description: t`Version ${status.version} is saved but not reviewed. Review it before an application uses it.`,
        action: t`Review profile`,
      };
    case "failed":
      return {
        chip: t`Failed`,
        tone: "error",
        description: t`Generating version ${status.version} saved no facts. Check your career evidence, then try again.`,
        action: t`Open profile`,
      };
    case "reviewed":
      return {
        chip: t`Reviewed`,
        tone: "ready",
        description: t`Version ${status.version} is reviewed and ready for applications.`,
        action: t`Review facts`,
      };
  }
}

/**
 * The Career profile card while a generation runs: it reports the work in progress whatever the
 * saved status was, and its action opens the live progress on the profile page.
 */
export const profileGenerationPresentation = (): HomeStatusPresentation =>
  Object.freeze({
    chip: t`In progress`,
    tone: "progress",
    description: t`Your career profile is being generated. You can keep using Redakloop meanwhile; open the profile to follow the progress or cancel.`,
    action: t`View progress`,
  });

/** The workspace operation that holds back the actions that change applications. */
export type HomeActivity = "profile-generation" | "other";

/** Why New application, import, archive and delete are unavailable for now. */
export function homeActionsBlockedReason(activity: HomeActivity): string {
  switch (activity) {
    case "profile-generation":
      return t`New applications, imports and archiving are available again once the career profile is generated.`;
    case "other":
      return t`New applications, imports and archiving are available again once the current workspace operation finishes.`;
  }
}

/** The newest saved profile of the workspace, classified, with its id for follow-up reads. */
export interface HomeProfileReading {
  readonly status: HomeProfileStatus;
  /** Present when a saved profile exists. */
  readonly profileId?: string;
}

/**
 * Reads the newest saved profile and classifies it. Generation failures are saved as an empty
 * draft with the recorded cause, so the version itself is read to tell "failed" from "draft".
 */
export async function readHomeProfile(
  capabilities: HostProfileCapabilities,
  workspaceId: string,
): Promise<HomeProfileReading> {
  const listSummaries = capabilities.listCanonicalCandidateProfileSummaries;
  if (listSummaries === undefined) return { status: { kind: "unsupported" } };
  try {
    const newest = (await listSummaries(workspaceId))[0];
    if (newest === undefined) return { status: { kind: "none" } };
    const { profileId } = newest;
    if (newest.status === "reviewed") {
      return { status: { kind: "reviewed", version: newest.latestVersion }, profileId };
    }
    const read = capabilities.getCanonicalCandidateProfile;
    if (read !== undefined) {
      const record = await read(newest.profileId, newest.latestVersion);
      const outcome = projectCanonicalCandidateProfileOutcome(
        record,
        newest.profileId,
        newest.profileId,
      );
      if (outcome.kind === "extraction-failure") {
        return { status: { kind: "failed", version: newest.latestVersion }, profileId };
      }
    }
    return { status: { kind: "draft", version: newest.latestVersion }, profileId };
  } catch {
    return { status: { kind: "unavailable" } };
  }
}

export async function loadHomeProfileStatus(
  capabilities: HostProfileCapabilities,
  workspaceId: string,
): Promise<HomeProfileStatus> {
  return (await readHomeProfile(capabilities, workspaceId)).status;
}

// -- Career evidence -------------------------------------------------------------------------

export interface HomeEvidencePresentation {
  readonly chip: string;
  readonly tone: HomeTone;
  /** The knowledge base name and source count, or a sentence when there is no base. */
  readonly headline: string;
  readonly detail: string;
  /** True when the candidate has no usable career evidence yet. */
  readonly empty: boolean;
  readonly action: string;
}

export function evidencePresentation(
  status: CareerEvidenceStatus,
  legacySourceCount: number,
): HomeEvidencePresentation {
  const emptyDetail = t`Add a CV, portfolio or other source so Redakloop can quote you accurately.`;
  switch (status.kind) {
    case "loading":
      return {
        chip: t`Checking`,
        tone: "neutral",
        headline: t`Reading career evidence…`,
        detail: "",
        empty: false,
        action: t`Add or manage documents`,
      };
    case "unavailable":
      return {
        chip: t`Unavailable`,
        tone: "error",
        headline: t`The selected knowledge base could not be read`,
        detail: t`Open career evidence to choose or repair it.`,
        empty: false,
        action: t`Add or manage documents`,
      };
    case "selected": {
      const empty = status.sourceCount === 0;
      return {
        chip: empty ? t`Empty` : status.blockedCount > 0 ? t`Needs attention` : t`Ready`,
        tone: empty || status.blockedCount > 0 ? "attention" : "ready",
        headline: careerEvidenceSourcesText(status),
        detail: empty ? emptyDetail : careerEvidenceReadinessText(status),
        empty,
        action: empty ? t`Add career evidence` : t`Add or manage documents`,
      };
    }
    case "none":
    case "unsupported": {
      if (legacySourceCount > 0) {
        return {
          chip: t`Ready`,
          tone: "ready",
          headline: t`${countedNouns.sourceFile(legacySourceCount)} in this workspace`,
          detail: t`Stored with the workspace rather than in a knowledge base.`,
          empty: false,
          action: t`Add or manage documents`,
        };
      }
      return {
        chip: t`None yet`,
        tone: "attention",
        headline: t`No career evidence yet`,
        detail: emptyDetail,
        empty: true,
        action: t`Add career evidence`,
      };
    }
  }
}

// -- Applications: shared with the phone app (#3357) -----------------------------------------

export * from "@draft-loop/client-core/application-list-model";
