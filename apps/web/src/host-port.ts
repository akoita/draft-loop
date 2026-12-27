import { createCapabilityPort } from "@draft-loop/ui/bridge";
import { createBridgeReviewPort, type HostSetupPort } from "@draft-loop/ui/native";

import { createActivityFeed } from "./activity-feed-host.js";
import { createApplicationFolders } from "./application-folder-host.js";
import { createCoverLetterKit } from "./cover-letter-kit-host.js";
import { createFactSuggestions } from "./fact-suggestions-host.js";
import { createFactUsage } from "./fact-usage-host.js";
import { createFindingsReport } from "./findings-report-host.js";
import { createHostCall } from "./host-call.js";
import { createHttpBridge, type HttpBridgeOptions } from "./http-bridge.js";
import { createKnowledge } from "./knowledge-host.js";
import { createLedger } from "./ledger-host.js";
import { createProfile } from "./profile-host.js";
import { createRunRequirementEvidence } from "./run-requirement-evidence-host.js";
import { createRunTrace } from "./run-trace-host.js";
import { saveFile } from "./save-file.js";
import { ownerWorkspaceId } from "./workspace-model.js";

/** Everything the shared screens can do on the hosted service, as typed calls to its API. */
export function createHostPort(options: HttpBridgeOptions): HostSetupPort {
  const { client } = options;
  const call = createHostCall(options);
  const download = options.download ?? saveFile;
  return {
    ...createBridgeReviewPort(createCapabilityPort(createHttpBridge(options))),
    ...createProfile(client, call, options.workspaceId ?? ownerWorkspaceId),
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
