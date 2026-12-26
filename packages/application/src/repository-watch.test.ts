import { GithubReadError } from "@draft-loop/ingestion/github-repository";
import type {
  CareerRepositoriesSettings,
  CareerRepository,
} from "@draft-loop/schemas/career-repositories";
import type { WorkspaceSettingsPort } from "@draft-loop/storage";
import { describe, expect, it } from "vitest";

import { readCareerRepositories, writeCareerRepositories } from "./career-repositories.js";
import { checkRepositoriesForNewWork } from "./repository-watch.js";

const root = "/workspace";
const entry = (extra: Partial<CareerRepository> = {}): CareerRepository => ({
  name: "ada-example/tidemark",
  origin: "evidence",
  yours: true,
  enabled: true,
  readCommit: "c1",
  readAt: "2026-05-02T10:00:00.000Z",
  lastRead: { at: "2026-05-02T10:05:00.000Z", outcome: "added" },
  ...extra,
});

async function world(
  repositories: CareerRepository[],
  extra: Partial<CareerRepositoriesSettings> = {},
) {
  const docs = new Map<string, string>();
  const settings = {
    read: async (_root: string, name: string) => docs.get(name),
    write: async (_root: string, name: string, content: string) => void docs.set(name, content),
  } as unknown as WorkspaceSettingsPort;
  await writeCareerRepositories(settings, root, {
    schemaVersion: 1,
    enabled: true,
    logins: [],
    repositories,
    ...extra,
  });
  const asked: string[] = [];
  const state = { commit: "c2", failure: undefined as Error | undefined };
  return {
    state,
    asked,
    check: (now: string) =>
      checkRepositoriesForNewWork(
        {
          settings,
          reader: {
            head: async (name) => {
              asked.push(name);
              if (state.failure !== undefined) throw state.failure;
              return { commit: state.commit, pushedAt: now };
            },
          },
          now: () => new Date(now),
        },
        root,
      ),
    saved: () => readCareerRepositories(settings, root),
  };
}

describe("noticing new work in a person's repositories (#4213)", () => {
  it("marks new work at once and asks for its read when the last one is a week old", async () => {
    const at = await world([entry()]);
    expect(await at.check("2026-05-05T08:00:00.000Z")).toEqual({
      checked: 1,
      changed: 1,
      requested: 0,
    });
    expect((await at.saved()).repositories[0]).toMatchObject({
      newWorkAt: "2026-05-05T08:00:00.000Z",
    });
    expect(await at.check("2026-05-05T20:00:00.000Z")).toBeUndefined();
    expect(at.asked).toHaveLength(1);
    expect(await at.check("2026-05-09T11:00:00.000Z")).toMatchObject({ requested: 1 });
    expect((await at.saved()).repositories[0]).toMatchObject({
      newWorkAt: "2026-05-05T08:00:00.000Z",
      requestedAt: "2026-05-09T11:00:00.000Z",
    });
  });

  it("asks for nothing without a new commit, for a switch that is off, or past the cap", async () => {
    const same = await world([entry({ newWorkAt: "2026-05-04T08:00:00.000Z" })]);
    same.state.commit = "c1";
    expect(await same.check("2026-05-20T08:00:00.000Z")).toMatchObject({ changed: 0 });
    expect((await same.saved()).repositories[0]?.newWorkAt).toBeUndefined();
    const off = await world([entry({ enabled: false })]);
    expect(await off.check("2026-05-20T08:00:00.000Z")).toMatchObject({ checked: 0 });
    const main = await world([entry()], { enabled: false });
    expect(await main.check("2026-05-20T08:00:00.000Z")).toBeUndefined();
    const spent = await world([entry()], { spend: { month: "2026-05", usd: 1 } });
    expect(await spent.check("2026-05-20T08:00:00.000Z")).toMatchObject({
      changed: 1,
      requested: 0,
    });
    expect(await spent.check("2026-06-01T08:00:00.000Z")).toMatchObject({ requested: 1 });
  });

  it("tries a read again the next day only when it ended before it cost anything", async () => {
    const lastRead = (outcome: "paused" | "failed") => ({
      at: "2026-05-19T10:00:00.000Z",
      outcome,
    });
    const paused = await world([entry({ lastRead: lastRead("paused") })]);
    expect(await paused.check("2026-05-20T08:00:00.000Z")).toMatchObject({ requested: 1 });
    const failed = await world([entry({ lastRead: lastRead("failed") })]);
    expect(await failed.check("2026-05-20T08:00:00.000Z")).toMatchObject({ requested: 0 });
    const { readCommit: _, readAt: __, ...unread } = entry({ lastRead: lastRead("paused") });
    const never = await world([unread]);
    expect(await never.check("2026-05-20T08:00:00.000Z")).toEqual({
      checked: 0,
      changed: 0,
      requested: 1,
    });
  });

  it("starts over after GitHub's limit and passes over a repository it cannot see", async () => {
    const at = await world([entry()]);
    at.state.failure = new GithubReadError("rate-limited");
    await expect(at.check("2026-05-20T08:00:00.000Z")).rejects.toThrow();
    expect((await at.saved()).checkedAt).toBeUndefined();
    at.state.failure = new GithubReadError("not-found");
    expect(await at.check("2026-05-20T08:10:00.000Z")).toMatchObject({ checked: 0 });
    expect((await at.saved()).checkedAt).toBe("2026-05-20T08:10:00.000Z");
  });
});
