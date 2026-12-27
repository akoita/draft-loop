import type { ApiClient, ApiSchemas } from "@draft-loop/client-core/api-client";
import { applicationSummary } from "@draft-loop/client-core/application-summary";
import type { ApplicationSummaryView } from "@draft-loop/ui/application-contract";
import type { HostApplicationCapabilities } from "@draft-loop/ui/native";
import { t } from "@lingui/core/macro";

import { refuse } from "./bridge-refusal.js";
import type { HostCall } from "./host-call.js";
import { existingJobPageApplication } from "./job-page-duplicate.js";
import { jobFileBody } from "./sources-model.js";

type Application = ApiSchemas["Application"];
type ModelProfiles = NonNullable<ApplicationSummaryView["modelProfiles"]>;

const listed = async (client: ApiClient, workspaceId: string) =>
  (await client.call("GET /v1/workspaces/{workspaceId}/applications", { path: { workspaceId } }))
    .applications;

/** The named application, or the workspace's default one. */
export async function applicationFor(
  client: ApiClient,
  workspaceId: string,
  applicationId: string | undefined,
): Promise<Application> {
  if (applicationId !== undefined) {
    return client.call("GET /v1/workspaces/{workspaceId}/applications/{applicationId}", {
      path: { workspaceId, applicationId },
    });
  }
  const fallback = (await listed(client, workspaceId)).find(({ isDefault }) => isDefault);
  return fallback ?? refuse(t`The workspace has no default application.`);
}

/** The application's newest reviewed brief, the one a run starts from. */
export function reviewedBrief(application: Application) {
  const reviewed = application.briefs
    .filter(({ status }) => status === "reviewed")
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
  return reviewed === undefined
    ? undefined
    : { briefId: reviewed.briefId, version: reviewed.latestVersion };
}

/** An exact pair of model profiles as the API takes it, keeping chosen reasoning levels. */
export function modelProfilesBody({ author, critic }: ModelProfiles) {
  const exact = ({ id, version, effort }: ModelProfiles["author"]) =>
    effort === undefined ? { id, version } : { id, version, effort };
  return { author: exact(author), critic: exact(critic) };
}

type ApplicationsHost = Required<
  Pick<
    HostApplicationCapabilities,
    | "listApplications"
    | "createApplication"
    | "archiveApplication"
    | "renameApplication"
    | "setApplicationModels"
    | "setApplicationLanguage"
  >
>;

/** The workspace's job applications, over the application routes. */
export function createApplications(client: ApiClient, call: HostCall): ApplicationsHost {
  const change = async (
    workspaceId: string,
    applicationId: string,
    body: { readonly archived: boolean } | { readonly name: string },
  ) =>
    applicationSummary(
      await client.call("PATCH /v1/workspaces/{workspaceId}/applications/{applicationId}", {
        path: { workspaceId, applicationId },
        body,
      }),
    );
  return {
    listApplications: (workspaceId) =>
      call("application.list", async () =>
        (await listed(client, workspaceId)).map(applicationSummary),
      ),
    createApplication: (workspaceId, name, job) =>
      call("application.create", async () => {
        const path = { workspaceId };
        if (typeof job === "string") {
          return applicationSummary(
            await client.call("POST /v1/workspaces/{workspaceId}/applications", {
              path,
              body: { name, jobText: job },
            }),
          );
        }
        if ("file" in job) {
          // The API reads the file's text and keeps it as pasted text; the file is not stored.
          return applicationSummary(
            await client.call("POST /v1/workspaces/{workspaceId}/applications/from-file", {
              path,
              query: { name, fileName: job.file.name },
              ...jobFileBody(job.file),
            }),
          );
        }
        // The same address again opens the application already kept for it (#2942). Otherwise the
        // address and the person's approval are kept; the page is fetched at extraction.
        const existing = await existingJobPageApplication(client, workspaceId, job.url);
        return applicationSummary(
          existing ??
            (await client.call("POST /v1/workspaces/{workspaceId}/applications", {
              path,
              body: { name, jobUrl: job.url, jobUrlApproved: true },
            })),
        );
      }),
    archiveApplication: (workspaceId, applicationId, archived) =>
      call("application.archive", () => change(workspaceId, applicationId, { archived })),
    renameApplication: (workspaceId, applicationId, name) =>
      call("application.rename", () => change(workspaceId, applicationId, { name })),
    setApplicationModels: (workspaceId, applicationId, modelProfiles) =>
      call("application.set-models", async () =>
        applicationSummary(
          await client.call(
            "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/models",
            {
              path: { workspaceId, applicationId },
              body: {
                modelProfiles: modelProfiles ? modelProfilesBody(modelProfiles) : null,
              },
            },
          ),
        ),
      ),
    setApplicationLanguage: (workspaceId, applicationId, language) =>
      call("application.set-language", async () =>
        applicationSummary(
          await client.call(
            "PUT /v1/workspaces/{workspaceId}/applications/{applicationId}/language",
            { path: { workspaceId, applicationId }, body: { language } },
          ),
        ),
      ),
  };
}
