import { expect } from "vitest";

import {
  type WorkspaceActivityInput,
  type WorkspaceActivityStore,
  WorkspaceActivityStoreError,
} from "./workspace-activity.js";

/**
 * What every workspace activity store must do; the in-memory and Postgres tests both run it.
 * `other` is a second tenant's store where the implementation has tenants.
 */
export async function expectWorkspaceActivityStore(
  store: WorkspaceActivityStore,
  other?: WorkspaceActivityStore,
): Promise<void> {
  const started: WorkspaceActivityInput = {
    workspaceId: "owner",
    kind: "run_started",
    actor: { kind: "agent", clientId: "https://chatgpt.com/connector" },
    runId: "run-1",
    applicationId: "app-1",
  };
  const awaiting: WorkspaceActivityInput = {
    workspaceId: "owner",
    kind: "run_awaiting_approval",
    actor: { kind: "service" },
    runId: "run-1",
    applicationId: null,
  };

  // A tab that just opened starts from now: no events, and a cursor to ask from.
  const opened = await store.listAfter("owner", null, 100);
  expect(opened.events).toEqual([]);

  await store.append(started);
  await store.append({ ...started, workspaceId: "second" });
  await store.append(awaiting);

  const page = await store.listAfter("owner", opened.cursor, 100);
  expect(
    page.events.map(({ kind, actor, runId, applicationId, workspaceId }) => ({
      kind,
      actor,
      runId,
      applicationId,
      workspaceId,
    })),
  ).toEqual([started, awaiting]);
  const [first, second] = page.events;
  expect(first !== undefined && second !== undefined && first.sequence < second.sequence).toBe(
    true,
  );
  expect(Number.isNaN(Date.parse(first?.createdAt ?? ""))).toBe(false);
  expect(page.cursor).toBe(second?.sequence);

  // Nothing new after the cursor; the cursor stays.
  expect(await store.listAfter("owner", page.cursor, 100)).toEqual({
    events: [],
    cursor: page.cursor,
  });

  // A limit returns the oldest first, and the cursor of the last one returned.
  const limited = await store.listAfter("owner", opened.cursor, 1);
  expect(limited.events.map((event) => event.kind)).toEqual(["run_started"]);
  expect(limited.cursor).toBe(first?.sequence);

  // A token without a client is an agent too.
  await store.append({
    ...started,
    kind: "findings_decided",
    actor: { kind: "agent", clientId: null },
  });
  const tokenEvent = (await store.listAfter("owner", page.cursor, 100)).events[0];
  expect(tokenEvent?.actor).toEqual({ kind: "agent", clientId: null });

  // The person's own session in another tab is kept as the person (#3776).
  const tokenCursor = tokenEvent?.sequence ?? page.cursor;
  await store.append({ ...started, runId: "run-2", actor: { kind: "person" } });
  const personEvent = (await store.listAfter("owner", tokenCursor, 100)).events[0];
  expect(personEvent?.actor).toEqual({ kind: "person" });
  expect(personEvent?.runId).toBe("run-2");

  // Malformed events are refused, not stored.
  await expect(
    store.append({ ...started, kind: "anything" as WorkspaceActivityInput["kind"] }),
  ).rejects.toBeInstanceOf(WorkspaceActivityStoreError);
  await expect(store.append({ ...started, runId: "has space" })).rejects.toBeInstanceOf(
    WorkspaceActivityStoreError,
  );

  if (other !== undefined) {
    const theirs = await other.listAfter("owner", 0, 100);
    expect(theirs.events).toEqual([]);
  }
}
