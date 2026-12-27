import type { ApiClient } from "@draft-loop/client-core/api-client";
import type { ReviewAction, ReviewScreenState } from "@draft-loop/ui/model";
import type { HostApplicationCapabilities, HostSetupPort } from "@draft-loop/ui/native";
import { t } from "@lingui/core/macro";

import { applicationFor, modelProfilesBody, reviewedBrief } from "./applications-host.js";
import { refuse } from "./bridge-refusal.js";
import type { HostCall } from "./host-call.js";
import { createReviewActions, type DownloadFile } from "./review-actions.js";
import { ownerWorkspaceId, ownerWorkspaceName } from "./workspace-model.js";

export interface ReviewHostOptions {
  /** The workspace on screen, whose review a load opens. */
  readonly workspaceId: string;
  /**
   * The name the screens show for `workspaceId`, read on each load so a rename shows at once. The
   * API names a record by its id, which a person never chose (#3197).
   */
  readonly workspaceName?: (() => string | undefined) | undefined;
  /** A fresh key for each run start, so a retried request never begins a second run. */
  readonly idempotencyKey: () => string;
  readonly download: DownloadFile;
}

type ReviewPort = Pick<HostSetupPort, "load" | "dispatch"> &
  Required<
    Pick<
      HostApplicationCapabilities,
      "selectApplication" | "openRun" | "loadRunForComparison" | "chooseRun"
    >
  >;

export interface ReviewHost {
  readonly port: ReviewPort;
  /** The application the review is open on; undefined for the workspace's default one. */
  readonly openedApplication: () => string | undefined;
}

/** The review on screen: which application and run it shows, and the person's actions on it. */
export function createReview(
  client: ApiClient,
  call: HostCall,
  { workspaceId, workspaceName, idempotencyKey, download }: ReviewHostOptions,
): ReviewHost {
  const act = createReviewActions(client, idempotencyKey, download);
  // The application the review is scoped to; every load and run start carries it.
  let applicationId: string | undefined;
  // An earlier run of that application opened from the run list; undefined shows the latest.
  let runId: string | undefined;

  /** The run as the server projects it, with the workspace named in words, never by its id. */
  const read = async (
    workspace: string,
    application: string | undefined,
    run: string | undefined,
  ): Promise<ReviewScreenState> => {
    const state = (await client.call("GET /v1/workspaces/{workspaceId}/review-state", {
      path: { workspaceId: workspace },
      query: {
        ...(application === undefined ? {} : { applicationId: application }),
        ...(run === undefined ? {} : { runId: run }),
      },
    })) as ReviewScreenState;
    const name =
      workspace === ownerWorkspaceId
        ? ownerWorkspaceName()
        : workspace === workspaceId
          ? workspaceName?.()
          : undefined;
    return name === undefined ? state : { ...state, workspaceName: name };
  };
  const load = () =>
    call("review.load", () =>
      read(workspaceId, applicationId, applicationId === undefined ? undefined : runId),
    );
  /** Opens a run; one that cannot be opened leaves the review on the latest run. */
  const open = async (selected: string | undefined) => {
    runId = selected;
    try {
      return await load();
    } catch (error) {
      runId = undefined;
      throw error;
    }
  };

  const start = async (workspace: string, action: Extract<ReviewAction, { type: "start" }>) => {
    if (action.pageTarget !== undefined) {
      return refuse(t`Set the draft's length in the writing policy on the hosted service.`);
    }
    if (action.requirementsSource === "job-description") {
      return refuse(t`The hosted service starts a run from the reviewed requirements.`);
    }
    const application = await applicationFor(client, workspace, applicationId);
    const opportunityBrief =
      reviewedBrief(application) ?? refuse(t`Review this application's requirements first.`);
    const { modelProfiles, candidateProfile } = action;
    // The simple path turns autopilot on for the person before the run starts (#3602).
    if (action.autopilot === true) {
      await client.call("PUT /v1/workspaces/{workspaceId}/autopilot", {
        path: { workspaceId: workspace },
        body: { enabled: true },
      });
    }
    await client.call("POST /v1/workspaces/{workspaceId}/runs", {
      path: { workspaceId: workspace },
      header: { "idempotency-key": idempotencyKey() },
      body: {
        applicationId: application.id,
        opportunityBrief,
        ...(candidateProfile === undefined ? {} : { candidateProfile }),
        ...(modelProfiles === undefined ? {} : { modelProfiles: modelProfilesBody(modelProfiles) }),
      },
    });
    // The started run is the application's newest, so no run is named.
    return read(workspace, application.id, undefined);
  };

  return {
    openedApplication: () => applicationId,
    port: {
      load,
      selectApplication: (selected, openRunId) => {
        applicationId = selected ?? undefined;
        runId = selected === null ? undefined : openRunId;
      },
      openRun: (selected) => open(selected ?? undefined),
      loadRunForComparison: (selected) =>
        call("review.load", () => read(workspaceId, applicationId, selected)),
      chooseRun: async (workspace, selected, reason) => {
        const chosenFor = applicationId;
        if (chosenFor === undefined) {
          throw new Error(t`Open an application before choosing one of its runs.`);
        }
        await call("application.choose-run", () =>
          client.call("PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/chosen-run", {
            path: { workspaceId: workspace, applicationId: chosenFor },
            body: { runId: selected, ...(reason === null ? {} : { reason }) },
          }),
        );
        return open(selected);
      },
      dispatch: async (state, action) => {
        const next = await call("review.dispatch", async () => {
          if (action.type === "start") return start(state.workspaceId, action);
          await act(state.workspaceId, state.runId, action);
          // The run as the server now holds it, decisions and edits included; before the first
          // run, the start state.
          return read(
            state.workspaceId,
            applicationId,
            state.runId === "pending" ? undefined : state.runId,
          );
        });
        // A new review is the application's latest run, so later loads follow it.
        if (action.type === "start") runId = undefined;
        return next;
      },
    },
  };
}
