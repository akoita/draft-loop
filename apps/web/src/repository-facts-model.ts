import {
  ApiRequestError,
  type ApiSchemas,
  describeError,
} from "@draft-loop/client-core/api-client";
import { countedNouns } from "@draft-loop/ui/counted-nouns";
import { plural, t } from "@lingui/core/macro";

/** What the Career evidence page says about the repositories Redakloop may read (#4202). */

export type CareerRepositories = ApiSchemas["CareerRepositories"];
export type CareerRepository = CareerRepositories["repositories"][number];
type Outcome = NonNullable<CareerRepository["lastRead"]>["outcome"];

/** Whether the server has no such feature, so the page shows nothing about it. */
export function repositoryFactsOff(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === "repository_facts_off";
}

export function repositoryFactsProblem(error: unknown): string {
  if (error instanceof ApiRequestError) {
    switch (error.code) {
      case "too_many_repositories":
        return t`At most 10 repositories can be on. Turn one off first.`;
      case "invalid_repository_address":
        return t`Give the address of a public GitHub repository, such as github.com/owner/name.`;
      case "github_busy":
        return t`GitHub takes no more requests from Redakloop for now. Try again in an hour.`;
      case "github_unavailable":
        return t`GitHub did not answer. Try again in a few minutes.`;
      case "reading_off":
        return t`Turn reading on for this repository first.`;
    }
  }
  return describeError(error);
}

/** Shown at once: what is on, waits, was read or added facts. The others stay folded. */
export function splitRepositories(repositories: readonly CareerRepository[]): {
  readonly shown: readonly CareerRepository[];
  readonly others: readonly CareerRepository[];
} {
  const first = (entry: CareerRepository) =>
    entry.enabled || entry.facts.length > 0 || entry.lastRead !== undefined;
  return {
    shown: repositories.filter(first),
    others: repositories.filter((entry) => !first(entry)),
  };
}

/** Whether a read is waiting or running, so the page looks again. */
export function readsWaiting({ enabled, repositories }: CareerRepositories): boolean {
  return enabled && repositories.some((entry) => entry.enabled && entry.requestedAt !== undefined);
}

/** Without a word from the worker for this long, a read is taken for stuck. */
const stuckAfterMs = 15 * 60 * 1_000;

/** Where a read asked for stands: under way, waiting behind others, or stuck; none without one. */
export type ReadStanding =
  | { readonly kind: "reading"; readonly reading: NonNullable<CareerRepository["reading"]> }
  | { readonly kind: "waiting"; readonly before: number }
  | { readonly kind: "stuck" };

/** The standing of each read asked for, by name: the worker takes the list from the top. */
export function readStandings(
  { enabled, repositories }: Pick<CareerRepositories, "enabled" | "repositories">,
  now: Date = new Date(),
): ReadonlyMap<string, ReadStanding> {
  const asked = enabled
    ? repositories.filter((entry) => entry.enabled && entry.requestedAt !== undefined)
    : [];
  const recent = (at: string) => now.getTime() - Date.parse(at) < stuckAfterMs;
  const live = asked.find(({ reading }) => reading !== undefined && recent(reading.at));
  const standings = new Map<string, ReadStanding>();
  let before = live === undefined ? 0 : 1;
  for (const entry of asked) {
    if (entry === live && entry.reading !== undefined) {
      standings.set(entry.name, { kind: "reading", reading: entry.reading });
    } else if (live === undefined && !recent(entry.reading?.at ?? entry.requestedAt ?? "")) {
      standings.set(entry.name, { kind: "stuck" });
    } else {
      standings.set(entry.name, { kind: "waiting", before });
      before += 1;
    }
  }
  return standings;
}

export function readStandingText(standing: ReadStanding): string {
  if (standing.kind === "stuck") return t`Taking longer than usual. You can ask for it again`;
  if (standing.kind === "waiting") {
    return standing.before === 0
      ? t`Starts in a moment`
      : plural(standing.before, {
          one: "Waiting its turn, # repository before it",
          other: "Waiting its turn, # repositories before it",
        });
  }
  const { step, part, parts } = standing.reading;
  switch (step) {
    case "fetching":
      return t`Getting its pages from GitHub…`;
    case "saving":
      return t`Adding its facts to your profile…`;
    case "finding":
      return part === undefined || parts === undefined || parts === 1
        ? t`Looking for facts in its pages…`
        : t`Looking for facts in its pages, part ${part} of ${parts}…`;
  }
}

/** One line on the reads that are left, while any is under way or waits its turn. */
export function readsLeftText(standings: ReadonlyMap<string, ReadStanding>): string | undefined {
  const left = [...standings.values()].filter(({ kind }) => kind !== "stuck").length;
  if (left === 0) return undefined;
  return plural(left, {
    one: "# repository left to read. This page updates by itself, and you can leave it.",
    other:
      "# repositories left to read, one after the other, about a minute or two each. This page updates by itself, and you can leave it.",
  });
}

/** Whether a read has taken in all there is: nothing newer was seen, and no better reading waits. */
export function upToDate({ lastRead, betterReading, newWorkAt }: CareerRepository): boolean {
  const outcome = lastRead?.outcome;
  const finished = outcome === "added" || outcome === "unchanged" || outcome === "nothing-new";
  return finished && !betterReading && newWorkAt === undefined;
}

/** Whether another read would end the same way: a fork the person did not add, or nothing there. */
export function readCannotHelp({ lastRead, origin }: CareerRepository): boolean {
  return lastRead?.outcome === "fork" && origin !== "person";
}

/** The repositories one press reads: on, not asked for yet, and with something to take in. */
export function repositoriesToRead(
  view: CareerRepositories,
  standings: ReadonlyMap<string, ReadStanding>,
): readonly string[] {
  if (!view.enabled) return [];
  const lost = new Set(["not-found", "no-contribution"]);
  return view.repositories
    .filter((entry) => {
      const standing = standings.get(entry.name);
      return (
        entry.enabled &&
        (standing === undefined || standing.kind === "stuck") &&
        (standing !== undefined || !upToDate(entry)) &&
        !readCannotHelp(entry) &&
        !lost.has(entry.lastRead?.outcome ?? "")
      );
    })
    .map(({ name }) => name);
}

/** The label beside a repository's name: whether it has been read, at a glance. */
export function repositoryLabel(
  entry: CareerRepository,
  standing?: ReadStanding,
): { readonly kind: "read" | "working" | "again" | "unread"; readonly text: string } {
  if (standing?.kind === "reading") return { kind: "working", text: t`Reading` };
  if (standing?.kind === "waiting") return { kind: "working", text: t`Waiting` };
  if (standing === undefined && upToDate(entry)) return { kind: "read", text: t`Read` };
  return entry.facts.length > 0
    ? { kind: "again", text: t`Needs a new read` }
    : { kind: "unread", text: t`Not read` };
}

/** The repositories in their order, those read and up to date last, so a short list hides those. */
export function unfinishedFirst(
  entries: readonly CareerRepository[],
  standings: ReadonlyMap<string, ReadStanding>,
): readonly CareerRepository[] {
  const read = (entry: CareerRepository) =>
    repositoryLabel(entry, standings.get(entry.name)).kind === "read";
  return [...entries.filter((entry) => !read(entry)), ...entries.filter(read)];
}

/** What the finished reads left in the profile; nothing while a read is asked for. */
export function readsDoneText(
  { repositories }: Pick<CareerRepositories, "repositories">,
  standings: ReadonlyMap<string, ReadStanding>,
): string | undefined {
  if (standings.size > 0) return undefined;
  const facts = repositories.reduce((sum, entry) => sum + entry.facts.length, 0);
  if (facts === 0) return undefined;
  return plural(facts, {
    one: "Reading is finished. # fact from your repositories is in your career profile, and new applications can use it.",
    other:
      "Reading is finished. # facts from your repositories are in your career profile, and new applications can use them.",
  });
}

/** Which group of the list a profile field belongs to, by the titles' order below. */
const groupOf: Readonly<Record<string, number>> = {
  name: 0,
  description: 0,
  contribution: 1,
  result: 2,
  architecture: 3,
  technology: 3,
  feature: 4,
  practice: 5,
};

/** A repository's facts by what they say, the person's own part near the top. */
export function groupedFacts(
  facts: CareerRepository["facts"],
): readonly { readonly title: string; readonly facts: readonly string[] }[] {
  const titles = [
    t`What it is`,
    t`What you did`,
    t`Measured results`,
    t`How it is built`,
    t`What it does`,
    t`How its quality is checked`,
  ];
  return titles.flatMap((title, group) => {
    const own = facts.filter(({ field }) => (groupOf[field] ?? 0) === group);
    return own.length === 0 ? [] : [{ title, facts: own.map(({ text }) => text) }];
  });
}

/** Whether a read or a removal changed what the profile holds between two answers. */
export function factsChanged(before: CareerRepositories, after: CareerRepositories): boolean {
  const held = ({ repositories }: CareerRepositories) =>
    JSON.stringify(repositories.map(({ name, facts }) => [name, facts]));
  return held(before) !== held(after);
}

function outcomeText(outcome: Outcome, added: number): string {
  switch (outcome) {
    case "added":
      return plural(added, {
        one: "# fact added to your profile",
        other: "# facts added to your profile",
      });
    case "nothing-new":
      return t`Read, nothing new for your profile`;
    case "unchanged":
      return t`No change since the last read`;
    case "no-profile":
      return t`Build your career profile first, then read it`;
    case "no-contribution":
      return t`No commit by you was found in it`;
    case "fork":
      return t`Not read, because it is a fork`;
    case "not-found":
      return t`GitHub has no public repository at this address`;
    case "github-busy":
      return t`GitHub was busy. Read it again in an hour`;
    case "github-unavailable":
      return t`GitHub did not answer. Read it again later`;
    case "month-limit":
      return t`This month's reading limit is reached. It starts again next month`;
    case "too-large":
      return t`Too long to read within the cost limit`;
    case "consent-required":
      return t`Not read: allow your material to be sent to OpenAI first`;
    case "paused":
      return t`Not read: AI features are paused for now. Try again later`;
    case "failed":
      return t`The read failed and added nothing. You can try again`;
  }
}

const updateDays = 7;

/** What happens with commits a daily check saw and no read has taken in; nothing without any. */
export function newWorkText(
  { enabled, requestedAt, newWorkAt, lastRead }: CareerRepository,
  {
    enabled: readingOn,
    monthLimitReached,
    watched,
  }: Pick<CareerRepositories, "enabled" | "monthLimitReached" | "watched">,
  day: (at: string) => string,
  now: Date = new Date(),
): string | undefined {
  if (!enabled || !readingOn || !watched || requestedAt !== undefined || newWorkAt === undefined) {
    return undefined;
  }
  if (monthLimitReached) return t`New work found. It will be read next month`;
  const due = Date.parse(lastRead?.at ?? newWorkAt) + updateDays * 24 * 60 * 60 * 1_000;
  return due > now.getTime()
    ? t`New work found. It will be read on ${day(new Date(due).toISOString())}, or now if you ask`
    : t`New work found. It will be read at the next daily check`;
}

/** One line on where a repository stands. */
export function repositoryStatusText(
  entry: CareerRepository,
  readingOn: boolean,
  day: (at: string) => string,
  standing?: ReadStanding,
): string {
  const { enabled, lastRead, facts } = entry;
  if (standing !== undefined) return readStandingText(standing);
  if (lastRead !== undefined) {
    // The person took its facts out since: the read's count would say they are still there.
    if (lastRead.outcome === "added" && facts.length === 0) {
      return t`Read, and none of its facts are in your profile now`;
    }
    const at = day(lastRead.at);
    // What the profile holds now matters more than what the last read added to it.
    if (upToDate(entry) && facts.length > 0) {
      const held = plural(facts.length, {
        one: "# fact in your profile",
        other: "# facts in your profile",
      });
      return `${held} · ${t`checked ${at}`}`;
    }
    return `${outcomeText(lastRead.outcome, lastRead.added ?? 0)} · ${at}`;
  }
  if (!enabled) return t`Not read`;
  return readingOn ? t`Not read yet` : t`Will be read once reading is on`;
}

/** What the last read went through, when it read anything. */
export function readDetailText({ lastRead }: CareerRepository): string | undefined {
  if (lastRead?.documents === undefined) return undefined;
  const documents = countedNouns.document(lastRead.documents);
  const pulls = plural(lastRead.pullRequests ?? 0, {
    one: "# merged pull request",
    other: "# merged pull requests",
  });
  const leftOut = lastRead.leftOut ?? 0;
  const read = t`Read ${documents} and ${pulls}.`;
  return leftOut === 0
    ? read
    : `${read} ${plural(leftOut, {
        one: "# passage was left out because it could hold a secret or an instruction to a model.",
        other:
          "# passages were left out because they could hold a secret or an instruction to a model.",
      })}`;
}
