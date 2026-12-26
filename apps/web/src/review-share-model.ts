import type { ApiClient, ApiSchemas } from "@draft-loop/client-core/api-client";

export type ShareState = ApiSchemas["ReviewShareState"];
export type Share = ApiSchemas["ReviewShare"];
export type ShareAudience = Share["audience"];
export type ShareOptions = Share["options"];
export type ShareDays = 7 | 30 | 90;

export const shareDays: readonly ShareDays[] = [7, 30, 90];

/** A new share starts at its narrowest: people named one by one, and nothing extra shown. */
export const newShareOptions: ShareOptions = {
  contactDetails: false,
  evidenceQuotes: false,
  decisions: false,
};

/** An email as the server keeps it, or undefined when it does not read as one. */
export function shareEmail(typed: string): string | undefined {
  const email = typed.trim().toLowerCase();
  return email.length <= 320 && /^[^\s@]+@[^\s@]+$/u.test(email) ? email : undefined;
}

export function sameOptions(left: ShareOptions, right: ShareOptions): boolean {
  return (
    left.contactDetails === right.contactDetails &&
    left.evidenceQuotes === right.evidenceQuotes &&
    left.decisions === right.decisions
  );
}

export interface RunRef {
  readonly workspaceId: string;
  readonly runId: string;
}

const sharePath = "/v1/workspaces/{workspaceId}/runs/{runId}/share" as const;

/** The Share window's calls on one run. */
export function reviewShareCalls(client: ApiClient, path: RunRef) {
  return {
    read: () => client.call(`GET ${sharePath}`, { path }),
    preview: (options: ShareOptions) =>
      client.call(`POST ${sharePath}/preview`, { path, body: { options } }),
    publish: (body: {
      readonly version: number;
      readonly audience: ShareAudience;
      readonly emails: readonly string[];
      readonly options: ShareOptions;
      readonly days?: ShareDays;
    }) => client.call(`PUT ${sharePath}`, { path, body: { ...body, emails: [...body.emails] } }),
    change: (body: {
      readonly audience?: ShareAudience;
      readonly emails?: readonly string[];
      readonly days?: ShareDays;
    }) => {
      const { emails, ...rest } = body;
      return client.call(`PATCH ${sharePath}`, {
        path,
        body: { ...rest, ...(emails === undefined ? {} : { emails: [...emails] }) },
      });
    },
    stop: () => client.call(`DELETE ${sharePath}`, { path }),
    /** The stored copy, as readers get it; the person who shared may open their own link. */
    openShared: async (token: string) =>
      (await client.call("POST /v1/shared-reviews/open", { body: { token } })).review,
  };
}
