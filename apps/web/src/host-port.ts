import type { ApiClient } from "@draft-loop/client-core/api-client";
import type { HostSetupPort } from "@draft-loop/ui/native";

import { createActivityFeed } from "./activity-feed-host.js";
import { createApplicationFolders } from "./application-folder-host.js";
import { createApplicationJob } from "./application-job-host.js";
import { createApplications } from "./applications-host.js";
import { createCoverLetterKit } from "./cover-letter-kit-host.js";
import { createFactSuggestions } from "./fact-suggestions-host.js";
import { createFactUsage } from "./fact-usage-host.js";
import { createFindingsReport } from "./findings-report-host.js";
import { createHostCall, type HostCallListeners } from "./host-call.js";
import { createKnowledge, type PickFile } from "./knowledge-host.js";
import { createLedger } from "./ledger-host.js";
import { createOpportunities } from "./opportunities-host.js";
import { createProfile } from "./profile-host.js";
import type { DownloadFile } from "./review-actions.js";
import { createReview } from "./review-host.js";
import { createRunRequirementEvidence } from "./run-requirement-evidence-host.js";
import { createRunTrace } from "./run-trace-host.js";
import { saveFile } from "./save-file.js";
import { ownerWorkspaceId } from "./workspace-model.js";
import { createWorkspaceSettings } from "./workspace-settings-host.js";

export interface HostPortOptions extends HostCallListeners {
  readonly client: ApiClient;
  /** The workspace on screen; the owner's workspace when unset. */
  readonly workspaceId?: string;
  /** The name the screens show for `workspaceId`, read on each load. */
  readonly workspaceName?: () => string | undefined;
  /** A fresh key for each run start; a random one when unset. */
  readonly idempotencyKey?: () => string;
  /** Opens a file picker for a career evidence upload; the browser's own file input when unset. */
  readonly pickFile?: PickFile;
  /** Saves an exported document; the browser's download when unset. */
  readonly download?: DownloadFile;
}

/** Everything the shared screens can do on the hosted service, as typed calls to its API. */
export function createHostPort(options: HostPortOptions): HostSetupPort {
  const { client } = options;
  const call = createHostCall(options);
  const download = options.download ?? saveFile;
  const workspaceId = options.workspaceId ?? ownerWorkspaceId;
  const { port: review, openedApplication } = createReview(client, call, {
    workspaceId,
    workspaceName: options.workspaceName,
    idempotencyKey: options.idempotencyKey ?? (() => globalThis.crypto.randomUUID()),
    download,
  });
  return {
    ...review,
    ...createApplications(client, call),
    ...createApplicationJob(client, call, workspaceId, openedApplication),
    ...createOpportunities(client, call, workspaceId, openedApplication),
    ...createWorkspaceSettings(client, call, review.load),
    ...createProfile(client, call, workspaceId),
    ...createKnowledge(client, call, options.pickFile),
    applicationFolders: createApplicationFolders(client, call),
    factUsage: createFactUsage(client, call),
    factSuggestions: createFactSuggestions(client, call),
    ledger: createLedger(client, call),
    runTrace: createRunTrace(client, call),
    findingsReport: createFindingsReport(client, call, download),
    activityFeed: createActivityFeed(client, call),
    runRequirementEvidence: createRunRequirementEvidence(client, call),
    coverLetterKit: createCoverLetterKit(client, call, download),
  };
}
