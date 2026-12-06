import { createMemoryWorkspaceActivityStore } from "@draft-loop/storage/workspace-activity";
import { describe, expect, it } from "vitest";

import { recordRunActivity, runActivityKind } from "./workspace-activity.js";

const error = (code: string, retryable: boolean) =>
  ({ code, message: "x", retryable }) as unknown as NonNullable<
    Parameters<typeof runActivityKind>[0]
  >["lastError"];

describe("run activity for open web tabs (#3559)", () => {
  it("names the moves the person can act on, once each", () => {
    const reviewing = { state: "reviewing", lastError: null } as const;
    const awaiting = { state: "awaiting-approval", lastError: null } as const;
    expect(runActivityKind(awaiting, reviewing)).toBe("run_awaiting_approval");
    expect(runActivityKind(awaiting, awaiting)).toBeUndefined();
    expect(runActivityKind({ state: "budget-exhausted", lastError: null }, reviewing)).toBe(
      "run_stopped",
    );
    expect(
      runActivityKind(
        { state: "reviewing", lastError: error("provider-refused", false) },
        reviewing,
      ),
    ).toBe("run_failed");
    // An error the run retries on its own, or one already told, says nothing.
    expect(
      runActivityKind({ state: "reviewing", lastError: error("rate-limit", true) }, reviewing),
    ).toBeUndefined();
    const failed = { state: "reviewing", lastError: error("provider-refused", false) } as const;
    expect(runActivityKind(failed, failed)).toBeUndefined();
    expect(runActivityKind(reviewing, { state: "drafting", lastError: null })).toBeUndefined();
    expect(runActivityKind(undefined, reviewing)).toBeUndefined();
  });

  it("records the move as the service, and reports a failed save without throwing", async () => {
    const store = createMemoryWorkspaceActivityStore();
    const job = { workspaceId: "workspace-1", runId: "run-1" };
    await recordRunActivity(
      store,
      job,
      { state: "awaiting-approval", lastError: null },
      { state: "reviewing", lastError: null },
      () => undefined,
    );
    const page = await store.listAfter("workspace-1", 0, 10);
    expect(page.events.map(({ kind, actor, runId }) => ({ kind, actor, runId }))).toEqual([
      { kind: "run_awaiting_approval", actor: { kind: "service" }, runId: "run-1" },
    ]);

    const errors: unknown[] = [];
    await recordRunActivity(
      {
        append: async () => {
          throw new Error("down");
        },
      },
      job,
      { state: "awaiting-approval", lastError: null },
      { state: "reviewing", lastError: null },
      (failure) => errors.push(failure),
    );
    expect(errors).toHaveLength(1);
  });
});
