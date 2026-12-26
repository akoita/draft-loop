import { GithubReadError, type GithubReader } from "@draft-loop/ingestion/github-repository";
import {
  type CareerRepository,
  type CareerRepositoryReadOutcome,
  careerRepositoryMonthlyCapUsd,
  careerRepositoryUpdateDays,
} from "@draft-loop/schemas/career-repositories";
import type { WorkspaceSettingsPort } from "@draft-loop/storage";

import { readCareerRepositories, writeCareerRepositories } from "./career-repositories.js";
import { spentIn } from "./repository-fact-reading.js";

/**
 * Noticing new work in the repositories a person turned on (#4213). Once a day it compares each
 * one's newest commit with the commit its facts come from, which calls no model. New work is read
 * by itself once the last read is a week old. Reading stays the queued read's job.
 */

const dayMs = 24 * 60 * 60 * 1_000;

/** Ways a read ended before it paid for anything, so it is worth asking for again. */
const worthAnotherTry: ReadonlySet<CareerRepositoryReadOutcome> = new Set([
  "no-profile",
  "github-busy",
  "github-unavailable",
  "month-limit",
  "paused",
]);

export interface RepositoryCheckResult {
  /** Repositories compared with GitHub. */
  readonly checked: number;
  /** Repositories with commits that were not read yet. */
  readonly changed: number;
  /** Reads this check asked for, which the caller queues. */
  readonly requested: number;
}

/**
 * Checks one workspace's repositories, at most once a UTC day; undefined when there was nothing to
 * do. GitHub's request limit throws and saves nothing, so the next check starts over.
 */
export async function checkRepositoriesForNewWork(
  dependencies: {
    readonly settings: WorkspaceSettingsPort;
    readonly reader: Pick<GithubReader, "head">;
    readonly now?: () => Date;
  },
  root: string,
): Promise<RepositoryCheckResult | undefined> {
  const { settings, reader } = dependencies;
  const now = (dependencies.now ?? (() => new Date()))();
  const at = now.toISOString();
  const start = await readCareerRepositories(settings, root);
  if (!start.enabled || start.checkedAt?.slice(0, 10) === at.slice(0, 10)) return undefined;
  const affordable = spentIn(start, at.slice(0, 7)) < careerRepositoryMonthlyCapUsd;

  /** By name, whether a repository changed and whether it is read now. */
  const found = new Map<string, { readonly changed: boolean; readonly read: boolean }>();
  let checked = 0;
  for (const entry of start.repositories) {
    if (!entry.enabled || entry.requestedAt !== undefined) continue;
    const unpaid = entry.lastRead !== undefined && worthAnotherTry.has(entry.lastRead.outcome);
    if (entry.readCommit === undefined) {
      if (unpaid) found.set(entry.name, { changed: false, read: affordable });
      continue;
    }
    try {
      const { commit } = await reader.head(entry.name);
      checked += 1;
      const changed = commit !== entry.readCommit;
      // A failed read may have been paid for, so it counts as the week's one.
      const last = unpaid ? entry.readAt : (entry.lastRead?.at ?? entry.readAt);
      const due =
        last === undefined ||
        now.getTime() - Date.parse(last) >= careerRepositoryUpdateDays * dayMs;
      found.set(entry.name, { changed, read: changed && due && affordable });
    } catch (error) {
      if (!(error instanceof GithubReadError) || error.code === "rate-limited") throw error;
      // Gone, private or out of reach today: what its earlier reads found stays.
    }
  }

  // Read again: the person may have moved a switch while GitHub answered.
  const current = await readCareerRepositories(settings, root);
  if (!current.enabled) return undefined;
  let changed = 0;
  let requested = 0;
  const marked = (entry: CareerRepository): CareerRepository => {
    const result = found.get(entry.name);
    if (result === undefined || !entry.enabled || entry.requestedAt !== undefined) return entry;
    if (result.changed) changed += 1;
    if (result.read) requested += 1;
    const { newWorkAt, ...held } = entry;
    return {
      ...held,
      ...(result.changed ? { newWorkAt: newWorkAt ?? at } : {}),
      ...(result.read ? { requestedAt: at } : {}),
    };
  };
  await writeCareerRepositories(settings, root, {
    ...current,
    checkedAt: at,
    repositories: current.repositories.map(marked),
  });
  return { checked, changed, requested };
}
