import type { ApiSchemas } from "./api-client.js";
import type { ApplicationSummaryView } from "./application-contract.js";
import {
  chosenApplicationRun,
  newestApplicationRunId,
  runEndedBeforeApproval,
} from "./application-run-order.js";

type Application = ApiSchemas["Application"];

/** The API's application in the screens' summary, ordered as the desktop host orders runs. */
export function applicationSummary(application: Application): ApplicationSummaryView {
  const chosenRun = chosenApplicationRun(application.runs, application.chosenRunId);
  const latestRunId = newestApplicationRunId(application.runs);
  const latestRun = application.runs.find((run) => run.id === latestRunId);
  return {
    id: application.id,
    name: application.name,
    jobSourceKind: application.jobSourceKind,
    status: application.status as ApplicationSummaryView["status"],
    isDefault: application.isDefault,
    ...(application.jobMissing ? { jobMissing: true } : {}),
    createdAt: application.createdAt,
    updatedAt: application.updatedAt,
    runCount: application.runs.length,
    briefCount: application.briefs.length,
    exportCount: application.exportCount,
    latestRunId,
    ...(latestRun !== undefined && runEndedBeforeApproval(latestRun.state)
      ? { latestRunEnded: true }
      : {}),
    archivedAt: application.archivedAt,
    ...(application.folderId === null ? {} : { folderId: application.folderId }),
    modelProfiles: application.modelProfiles,
    nameChosen: application.nameChosen,
    suggestedName: application.suggestedName,
    ...(chosenRun === undefined ? {} : { chosenRun }),
    ...(application.language === null ? {} : { language: application.language }),
  };
}
