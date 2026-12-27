import type { ApiClient, ApiResponse } from "@draft-loop/client-core/api-client";
import {
  type ApplicationJobResult,
  maximumApplicationJobTextLength,
} from "@draft-loop/ui/application-job-contract";
import type { HostOpportunityCapabilities } from "@draft-loop/ui/native";

import { applicationFor } from "./applications-host.js";
import type { HostCall } from "./host-call.js";
import { jobFileBody } from "./sources-model.js";

/** The API's job as the screens show it, with very long text cut. */
function jobResult(
  workspaceId: string,
  job: ApiResponse<"GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job">,
): ApplicationJobResult {
  const cut = (text: string) => text.slice(0, maximumApplicationJobTextLength);
  const { earlier } = job;
  const instructions = job.aiInstructions?.instructions ?? [];
  return {
    workspaceId,
    origin: job.origin,
    text: job.text === null ? null : cut(job.text),
    truncated: job.text !== null && job.text.length > maximumApplicationJobTextLength,
    url: job.url,
    savedAt: job.savedAt,
    copySource: job.copySource,
    earlier: earlier === null ? null : { ...earlier, text: cut(earlier.text) },
    // An older server sends no AI instructions; the screens then show no notice (#3336).
    ...(instructions.length === 0 ? {} : { aiInstructions: instructions }),
  };
}

type ApplicationJobHost = Required<
  Pick<
    HostOpportunityCapabilities,
    "getApplicationJob" | "saveApplicationJobCopy" | "replaceApplicationJob"
  >
>;

/** The job description of the application on screen, or of the workspace's default one. */
export function createApplicationJob(
  client: ApiClient,
  call: HostCall,
  workspaceId: string,
  openedApplication: () => string | undefined,
): ApplicationJobHost {
  const jobPath = async () => ({
    workspaceId,
    applicationId: (await applicationFor(client, workspaceId, openedApplication())).id,
  });
  return {
    getApplicationJob: () =>
      call("application.job", async () =>
        jobResult(
          workspaceId,
          await client.call("GET /v1/workspaces/{workspaceId}/applications/{applicationId}/job", {
            path: await jobPath(),
          }),
        ),
      ),
    saveApplicationJobCopy: (text) =>
      call("application.job-copy", async () =>
        jobResult(
          workspaceId,
          await client.call(
            "POST /v1/workspaces/{workspaceId}/applications/{applicationId}/job/copy",
            { path: await jobPath(), body: text === undefined ? {} : { text } },
          ),
        ),
      ),
    replaceApplicationJob: (job) =>
      call("application.job-replace", async () => {
        const path = await jobPath();
        if (typeof job !== "string" && "file" in job) {
          // The API reads the file's text and keeps it as the job; the file is not stored.
          return jobResult(
            workspaceId,
            await client.call(
              "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/job/from-file",
              { path, query: { fileName: job.file.name }, ...jobFileBody(job.file) },
            ),
          );
        }
        return jobResult(
          workspaceId,
          await client.call("PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/job", {
            path,
            // The person approved fetching the address in the form that gave it.
            body:
              typeof job === "string"
                ? { jobText: job }
                : { jobUrl: job.url, jobUrlApproved: true },
          }),
        );
      }),
  };
}
