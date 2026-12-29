import { ApiRequestError } from "@draft-loop/client-core/api-client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RepositoryFactsPanel } from "./repository-facts.js";
import {
  type CareerRepositories,
  type CareerRepository,
  factsChanged,
  groupedFacts,
  newWorkText,
  readDetailText,
  readStandings,
  readStandingText,
  readsLeftText,
  readsWaiting,
  repositoriesToRead,
  repositoryFactsOff,
  repositoryFactsProblem,
  repositoryLabel,
  repositoryStatusText,
  splitRepositories,
  unfinishedFirst,
} from "./repository-facts-model.js";

const repository = (extra: Partial<CareerRepository> = {}): CareerRepository => ({
  name: "ada-example/tidemark",
  origin: "evidence",
  yours: true,
  enabled: true,
  facts: [],
  betterReading: false,
  ...extra,
});
const list = (...repositories: CareerRepository[]): CareerRepositories => ({
  enabled: true,
  logins: ["ada-example"],
  repositories,
  maximumEnabled: 10,
  searchedAt: null,
  monthLimitReached: false,
  watched: false,
});
const render = (view: CareerRepositories, problem?: string) =>
  renderToStaticMarkup(
    <RepositoryFactsPanel
      view={view}
      busy={false}
      problem={problem}
      onChange={async () => true}
      onSearch={() => undefined}
      onRead={() => undefined}
      onRemoveFacts={() => undefined}
    />,
  );
const added = repository({
  facts: [
    { text: "Tidemark", field: "name" },
    { text: "Serves offline tide tables (alpha)", field: "feature" },
  ],
  lastRead: {
    at: "2026-05-02T10:00:00Z",
    outcome: "added",
    added: 2,
    documents: 3,
    pullRequests: 1,
    leftOut: 1,
    disagreements: [{ found: "Serves 40 harbours", profile: "Serves 35 harbours" }],
  },
});
const text = (entry: CareerRepository, on = true) => repositoryStatusText(entry, on, () => "2 May");

describe("the repositories on the Career evidence page (#4202)", () => {
  it("shows what a read added, what disagrees and how to undo it", () => {
    const html = render(list(added));
    expect(html).toContain("2 facts in your profile");
    expect(html).toContain("Show the 2 facts from this repository");
    expect(html).toContain("Serves offline tide tables (alpha)");
    expect(html).toContain("The repository says: Serves 40 harbours");
    expect(html).toContain("Read 3 documents and 1 merged pull request.");
    expect(html).toContain("Check for new work");
    expect(html).toContain("Remove its facts");
    expect(html.match(/role="switch"[^>]*aria-checked="true"/gu)).toHaveLength(2);
  });

  it("groups the facts, the person's own part before what the project does", () => {
    const fact = (text: string, field: string) => ({ text, field });
    const facts = [
      fact("Warns about storms", "feature"),
      fact("Added the storm model", "contribution"),
      fact("Something else", "unknown"),
    ];
    expect(groupedFacts(facts).map(({ title }) => title)).toEqual([
      "What it is",
      "What you did",
      "What it does",
    ]);
    const older = { ...added, betterReading: true };
    expect(render(list(older))).toContain("What it does");
    expect(render(list(older))).toContain("Read it again to replace these");
    expect(render(list(added))).not.toContain("Read it again");
  });

  it("says that new work is noticed, and when it will be read", () => {
    const watched = { ...list(added), watched: true };
    expect(render(list(added))).not.toContain("once a day");
    expect(render(watched)).toContain("new work once a day");
    const seen = { ...added, newWorkAt: "2026-05-04T08:00:00Z" };
    const say = (entry: CareerRepository, at: string, view = watched) =>
      newWorkText(entry, view, (value) => value.slice(0, 10), new Date(at));
    expect(say(seen, "2026-05-04T09:00:00Z")).toContain("read on 2026-05-09");
    expect(say(seen, "2026-05-20T09:00:00Z")).toContain("next daily check");
    const spent = { ...watched, monthLimitReached: true };
    expect(say(seen, "2026-05-20T09:00:00Z", spent)).toContain("next month");
    expect(say(added, "2026-05-04T09:00:00Z")).toBeUndefined();
    expect(say({ ...seen, requestedAt: "now" }, "2026-05-04T09:00:00Z")).toBeUndefined();
    expect(say(seen, "2026-05-04T09:00:00Z", list(added))).toBeUndefined();
  });

  it("offers no read while reading is off or one runs, and still the undo", () => {
    expect(render({ ...list(added), enabled: false })).not.toContain("Read now");
    expect(render({ ...list(added), enabled: false })).toContain("Remove its facts");
    const requestedAt = new Date().toISOString();
    expect(render(list({ ...added, requestedAt }))).not.toContain("Read now");
  });

  it("folds the repositories that are off, and says what to do without an account", () => {
    const off = repository({ name: "other-org/library", yours: false, enabled: false });
    const html = render({ ...list(repository(), off), logins: [] });
    expect(splitRepositories([repository(), off])).toMatchObject({
      shown: [{ name: "ada-example/tidemark" }],
      others: [{ name: "other-org/library" }],
    });
    expect(html).toContain("turn on one of 1 more");
    expect(html).toContain("only your part is kept");
    expect(html).toContain("add your GitHub profile address");
    expect(html).not.toContain("Find my repositories on GitHub");
    expect(render(list(), "It failed.")).toContain('role="alert"');
  });

  it("words each state in one line", () => {
    expect(text(repository(), false)).toBe("Will be read once reading is on");
    expect(text(repository())).toBe("Not read yet");
    expect(text(repository({ enabled: false }))).toBe("Not read");
    expect(text(added)).toBe("2 facts in your profile · checked 2 May");
    const lastRead = { at: "2026-05-02T10:00:00Z", outcome: "unchanged" } as const;
    expect(text({ ...added, lastRead })).toContain("2 facts in your profile");
    expect(text({ ...added, betterReading: true })).toBe("2 facts added to your profile · 2 May");
    expect(text({ ...added, newWorkAt: "2026-05-03T10:00:00Z" })).not.toContain("checked");
    expect(text({ ...added, facts: [] })).toContain("none of its facts are in your profile now");
    expect(
      text(repository({ lastRead: { at: "2026-05-02T10:00:00Z", outcome: "consent-required" } })),
    ).toContain("OpenAI");
    expect(readDetailText(added)).toContain("1 passage was left out");
    expect(readDetailText(repository())).toBeUndefined();
  });

  it("shows the one read under way at work, and the others waiting their turn (#4337)", () => {
    const now = new Date("2026-05-02T10:01:00Z");
    const asked = (name: string, extra: Partial<CareerRepository> = {}) =>
      repository({ name, requestedAt: "2026-05-02T10:00:00Z", ...extra });
    const reading = { at: "2026-05-02T10:00:30Z", step: "finding", part: 2, parts: 3 } as const;
    const waiting = [asked("a/two"), asked("a/three")];
    const view = list(added, asked("a/one", { reading }), ...waiting);
    const say = (from: CareerRepositories, at = now) =>
      [...readStandings(from, at).values()].map(readStandingText);
    expect(say(view)).toEqual([
      "Looking for facts in its pages, part 2 of 3…",
      "Waiting its turn, 1 repository before it",
      "Waiting its turn, 2 repositories before it",
    ]);
    expect(readsLeftText(readStandings(view, now))).toContain("3 repositories left to read");
    expect(say(list(...waiting))[0]).toBe("Starts in a moment");
    expect(say({ ...view, enabled: false })).toEqual([]);
    expect(readsLeftText(new Map())).toBeUndefined();
    const step = (next: "fetching" | "saving") =>
      say(list(asked("a/one", { reading: { at: reading.at, step: next } })))[0];
    expect(step("fetching")).toContain("GitHub");
    expect(step("saving")).toContain("your profile");
    // A worker that died says nothing more: the person can ask again.
    expect(say(view, new Date("2026-05-02T11:00:00Z"))).toEqual(
      Array(3).fill("Taking longer than usual. You can ask for it again"),
    );

    const at = new Date().toISOString();
    const live = asked("a/one", { requestedAt: at, reading: { ...reading, at } });
    const html = render(list(live, asked("a/two", { requestedAt: at })));
    expect(html.match(/profile-generation-spinner/gu)).toHaveLength(1);
    expect(html).not.toContain("Read now");
    expect(render(list(asked("a/one")))).toContain("Read now");
  });

  it("labels each repository with whether it has been read (#4356)", () => {
    const label = (entry: CareerRepository, standing?: Parameters<typeof repositoryLabel>[1]) =>
      repositoryLabel(entry, standing).text;
    const read = (outcome: NonNullable<CareerRepository["lastRead"]>["outcome"]) => ({
      lastRead: { at: "2026-05-02T10:00:00Z", outcome },
    });
    expect(label(added)).toBe("Read");
    expect(label(repository(read("nothing-new")))).toBe("Read");
    expect(label({ ...added, betterReading: true })).toBe("Needs a new read");
    expect(label({ ...added, newWorkAt: "2026-05-03T10:00:00Z" })).toBe("Needs a new read");
    expect(label({ ...added, ...read("github-busy") })).toBe("Needs a new read");
    expect(label(repository(read("github-busy")))).toBe("Not read");
    expect(label(repository())).toBe("Not read");
    expect(label(repository(), { kind: "waiting", before: 1 })).toBe("Waiting");
    const reading = { at: "2026-05-02T10:00:00Z", step: "fetching" } as const;
    expect(label(added, { kind: "reading", reading })).toBe("Reading");
    expect(label(added, { kind: "stuck" })).toBe("Needs a new read");
    expect(render(list(added))).toContain('repository-label-read">Read</span>');
  });

  it("offers one press for every repository that needs a read (#4392)", () => {
    const at = "2026-05-02T10:00:00Z";
    const asked = new Date().toISOString();
    const ended = (outcome: NonNullable<CareerRepository["lastRead"]>["outcome"]) => ({
      lastRead: { at, outcome },
    });
    const view = list(
      added,
      { ...added, name: "a/older", betterReading: true },
      { ...added, name: "a/news", newWorkAt: at },
      repository({ name: "a/unread" }),
      repository({ name: "a/off", enabled: false }),
      repository({ name: "a/asked", requestedAt: asked }),
      repository({ name: "a/fork", ...ended("fork") }),
      repository({ name: "a/gone", ...ended("not-found") }),
    );
    const names = (from: CareerRepositories) => repositoriesToRead(from, readStandings(from));
    expect(names(view)).toEqual(["a/older", "a/news", "a/unread"]);
    expect(names({ ...view, enabled: false })).toEqual([]);
    expect(render(view)).toContain("Read all 3 that need it");
    expect(render(view)).not.toContain("Reading is finished");
    expect(render(view)).toContain("One after the other: older, news and unread.");
    expect(render({ ...view, monthLimitReached: true })).not.toContain("Read all");
    expect(render(list(added, repository({ name: "a/unread" })))).not.toContain("Read all");
    // Its own button would do nothing either, unless the person added the fork.
    const fork = repository(ended("fork"));
    expect(render(list(fork))).not.toContain("Read now");
    expect(render(list({ ...fork, origin: "person" }))).toContain("Read now");
  });

  it("says that the reads are finished and where their facts are (#4356)", () => {
    const finished =
      "Reading is finished. 2 facts from your repositories are in your career profile";
    expect(render(list(added))).toContain(finished);
    expect(render(list(added))).not.toContain("See them in your career profile");
    expect(render(list(repository()))).not.toContain("Reading is finished");
    const requestedAt = new Date().toISOString();
    expect(render(list({ ...added, requestedAt }))).not.toContain("Reading is finished");
    // A read that got stuck did not finish.
    const stuck = { ...added, requestedAt: "2026-05-02T10:00:00Z" };
    expect(render(list(stuck))).not.toContain("Reading is finished");
    const linked = renderToStaticMarkup(
      <RepositoryFactsPanel
        view={list(added)}
        busy={false}
        onChange={async () => true}
        onSearch={() => undefined}
        onRead={() => undefined}
        onRemoveFacts={() => undefined}
        onOpenProfile={() => undefined}
      />,
    );
    expect(linked).toContain("See them in your career profile");
  });

  it("looks again only while a read waits, and tells the page when facts changed", () => {
    const waiting = list(repository({ requestedAt: "now" }));
    expect(readsWaiting(waiting)).toBe(true);
    expect(readsWaiting({ ...waiting, enabled: false })).toBe(false);
    expect(readsWaiting(list(added))).toBe(false);
    expect(factsChanged(waiting, list(added))).toBe(true);
    expect(factsChanged(waiting, waiting)).toBe(false);
  });

  it("shows nothing on a server without the feature and words the refusals", () => {
    const refusal = (code: string) => new ApiRequestError(409, code, "English text");
    expect(repositoryFactsOff(refusal("repository_facts_off"))).toBe(true);
    expect(repositoryFactsOff(new Error("offline"))).toBe(false);
    expect(repositoryFactsProblem(refusal("too_many_repositories"))).toContain("At most 10");
    expect(repositoryFactsProblem(refusal("github_busy"))).toContain("in an hour");
  });
});

describe("a long list of repositories", () => {
  it("shows the first ones and a button for all, those already read last", () => {
    const read = { ...added, name: "ada-example/read" };
    const others = Array.from({ length: 7 }, (_, index) =>
      repository({ name: `ada-example/project-${index}` }),
    );
    const ordered = unfinishedFirst([read, ...others], new Map());
    expect(ordered.at(-1)).toBe(read);

    const html = render(list(read, ...others));
    expect(html).toContain("Show all 8");
    expect(html).toContain("ada-example/project-4");
    expect(html).not.toContain('href="https://github.com/ada-example/project-5"');
  });
});
