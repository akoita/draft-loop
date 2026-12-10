import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  cachedRunStateMinimumLength,
  createRunState,
  enableRunStateCache,
  forgetCachedRunState,
} from "./run-state.js";
import type { SqlSession } from "./sql-client.js";

/** One table row per key, with a version that changes on every write, as `xmin`/`ctid` do. */
function fakeSession() {
  const rows = new Map<string, { value: string; version: number }>();
  let writes = 0;
  const valueReads: string[] = [];
  const query = async (sql: string, parameters: readonly unknown[] = []) => {
    const key = String(parameters[0]);
    if (sql.startsWith("INSERT")) {
      writes += 1;
      rows.set(key, { value: String(parameters[1]), version: writes });
      return [];
    }
    const row = rows.get(key);
    if (row === undefined) return [];
    if (sql.startsWith("SELECT value")) {
      valueReads.push(key);
      return [{ value: row.value, version: `${row.version}` }];
    }
    return [{ version: `${row.version}` }];
  };
  const session = {
    query,
    transaction: async (work: (executor: unknown) => unknown) => work({ query }),
  } as unknown as SqlSession;
  return { session, rows, valueReads };
}

const large = (fill: string) => fill.repeat(cachedRunStateMinimumLength);

describe("run state cache", () => {
  beforeEach(() => enableRunStateCache());
  afterEach(() => forgetCachedRunState());

  it("fetches a large value again only after its row changed", async () => {
    const { session, rows, valueReads } = fakeSession();
    const state = createRunState(session);
    await state.set("draft-loop:orchestration:run:run-1", large("a"));

    await expect(state.get("draft-loop:orchestration:run:run-1")).resolves.toBe(large("a"));
    await expect(state.get("draft-loop:orchestration:run:run-1")).resolves.toBe(large("a"));
    expect(valueReads).toEqual(["draft-loop:orchestration:run:run-1"]);

    // Another process (the worker) rewrites the row: the version moves, so the value is read.
    rows.set("draft-loop:orchestration:run:run-1", { value: large("b"), version: 99 });
    await expect(state.get("draft-loop:orchestration:run:run-1")).resolves.toBe(large("b"));
    expect(valueReads).toEqual([
      "draft-loop:orchestration:run:run-1",
      "draft-loop:orchestration:run:run-1",
    ]);
  });

  it("reads small values every time and forgets a deleted row", async () => {
    const { session, rows, valueReads } = fakeSession();
    const state = createRunState(session);
    await state.set("small", "x");
    await state.get("small");
    await state.get("small");
    expect(valueReads).toEqual(["small", "small"]);

    await state.set("draft-loop:orchestration:run:run-2", large("c"));
    await state.get("draft-loop:orchestration:run:run-2");
    rows.delete("draft-loop:orchestration:run:run-2");
    await expect(state.get("draft-loop:orchestration:run:run-2")).resolves.toBeUndefined();
  });

  it("keeps only run snapshots, not execution records", async () => {
    const { session, valueReads } = fakeSession();
    const state = createRunState(session);
    const key = "draft-loop:orchestration:execution:run-1:author";
    await state.set(key, large("e"));
    await state.get(key);
    await state.get(key);
    expect(valueReads).toEqual([key, key]);
  });

  it("never serves one session's row to a session that sees another row under the key", async () => {
    const tenantA = fakeSession();
    const tenantB = fakeSession();
    await createRunState(tenantA.session).set("draft-loop:orchestration:run:run-1", large("a"));
    await createRunState(tenantB.session).set("draft-loop:orchestration:run:run-1", large("b"));
    tenantB.rows.set("draft-loop:orchestration:run:run-1", { value: large("b"), version: 42 });

    await expect(
      createRunState(tenantA.session).get("draft-loop:orchestration:run:run-1"),
    ).resolves.toBe(large("a"));
    await expect(
      createRunState(tenantB.session).get("draft-loop:orchestration:run:run-1"),
    ).resolves.toBe(large("b"));
  });
});
