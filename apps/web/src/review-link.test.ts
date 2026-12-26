import type { ApiClient } from "@draft-loop/client-core/api-client";
import { describe, expect, it } from "vitest";

import { createReviewLinkMemory, locateReview, reviewRunFromHash } from "./review-link.js";

/** A client whose job searches hold these runs, each in application `app-<run>`. */
function clientWith(searches: Readonly<Record<string, readonly string[]>>): ApiClient {
  return {
    call: async (_route: string, input: { readonly path: { readonly workspaceId: string } }) => {
      const runs = searches[input.path.workspaceId];
      if (runs === undefined) throw new Error("refused");
      return { applications: runs.map((id) => ({ id: `app-${id}`, runs: [{ id }] })) };
    },
  } as unknown as ApiClient;
}

describe("the approval email's review link", () => {
  it("reads the run after #review= and nothing else", () => {
    expect(reviewRunFromHash("#review=run-1766-0a1b2c3d")).toBe("run-1766-0a1b2c3d");
    expect(reviewRunFromHash("")).toBeUndefined();
    expect(reviewRunFromHash("#coding-agents")).toBeUndefined();
    expect(reviewRunFromHash("#review=")).toBeUndefined();
    expect(reviewRunFromHash("#review=../me")).toBeUndefined();
    expect(reviewRunFromHash("#review=<script>")).toBeUndefined();
  });

  it("keeps the run for the tab until it is forgotten, and survives a storage that refuses", () => {
    const items = new Map<string, string>();
    const memory = createReviewLinkMemory(
      () =>
        ({
          getItem: (key: string) => items.get(key) ?? null,
          setItem: (key: string, value: string) => void items.set(key, value),
          removeItem: (key: string) => void items.delete(key),
        }) as unknown as Storage,
    );
    memory.keep("run-1");
    expect(memory.read()).toBe("run-1");
    memory.forget();
    expect(memory.read()).toBeUndefined();

    const refusing = createReviewLinkMemory(() => {
      throw new Error("denied");
    });
    refusing.keep("run-1");
    expect(refusing.read()).toBeUndefined();
  });

  it("finds the run's job search and application, passing over one it cannot read", async () => {
    const client = clientWith({ first: ["run-1"], second: ["run-2", "run-3"] });
    expect(await locateReview(client, ["refused", "first", "second"], "run-3")).toEqual({
      workspaceId: "second",
      applicationId: "app-run-3",
      runId: "run-3",
    });
    expect(await locateReview(client, ["first", "second"], "run-9")).toBeUndefined();
  });
});
