/**
 * The approval email's link (`/#review=RUN`): it opens that run's application in review. The link
 * names the run only. A job search's id is made from its name, which can be a person's, so the
 * screen finds the job search and the application itself, among those the member can open.
 */
import type { ApiClient } from "@draft-loop/client-core/api-client";

const reviewKey = "draft-loop.review-run";

/** Where a linked run was found. */
export interface LocatedReview {
  readonly workspaceId: string;
  readonly applicationId: string;
  readonly runId: string;
}

/** The run an address's fragment names, or undefined. */
export function reviewRunFromHash(hash: string): string | undefined {
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const runId = params.get("review") ?? "";
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(runId) ? runId : undefined;
}

/** The linked run, kept for this tab so it survives the sign-in round trip. */
export interface ReviewLinkMemory {
  read(): string | undefined;
  keep(runId: string): void;
  forget(): void;
}

export function createReviewLinkMemory(
  storage: () => Storage | undefined,
  key = reviewKey,
): ReviewLinkMemory {
  const quietly = <Value>(use: () => Value): Value | undefined => {
    try {
      return use();
    } catch {
      // Private windows may refuse storage: the link then opens Home.
      return undefined;
    }
  };
  return {
    read: () => quietly(() => storage()?.getItem(key)) ?? undefined,
    keep: (runId) => void quietly(() => storage()?.setItem(key, runId)),
    forget: () => void quietly(() => storage()?.removeItem(key)),
  };
}

/** The link memory in a browser tab. */
export const reviewLinkMemory = createReviewLinkMemory(() => globalThis.sessionStorage);

/** Finds a run among the job searches given. One that cannot be read is passed over. */
export async function locateReview(
  client: ApiClient,
  workspaceIds: readonly string[],
  runId: string,
): Promise<LocatedReview | undefined> {
  const found = await Promise.all(
    workspaceIds.map(async (workspaceId) => {
      try {
        const { applications } = await client.call(
          "GET /v1/workspaces/{workspaceId}/applications",
          {
            path: { workspaceId },
          },
        );
        const holder = applications.find(({ runs }) => runs.some((run) => run.id === runId));
        return holder === undefined ? undefined : { workspaceId, applicationId: holder.id, runId };
      } catch {
        return undefined;
      }
    }),
  );
  return found.find((place) => place !== undefined);
}
