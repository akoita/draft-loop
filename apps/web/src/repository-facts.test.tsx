import { ApiRequestError } from "@draft-loop/client-core/api-client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RepositoryFactsPanel } from "./repository-facts.js";
import {
  type CareerRepositories,
  type CareerRepository,
  factsChanged,
  readDetailText,
  readsWaiting,
  repositoryFactsOff,
  repositoryFactsProblem,
  repositoryStatusText,
  splitRepositories,
} from "./repository-facts-model.js";

const repository = (extra: Partial<CareerRepository> = {}): CareerRepository => ({
  name: "ada-example/tidemark",
  origin: "evidence",
  yours: true,
  enabled: true,
  facts: [],
  ...extra,
});
const list = (...repositories: CareerRepository[]): CareerRepositories => ({
  enabled: true,
  logins: ["ada-example"],
  repositories,
  maximumEnabled: 10,
  searchedAt: null,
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
  facts: ["Tidemark", "Serves offline tide tables (alpha)"],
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
    expect(html).toContain("2 facts added to your profile");
    expect(html).toContain("Show the 2 facts from this repository");
    expect(html).toContain("Serves offline tide tables (alpha)");
    expect(html).toContain("The repository says: Serves 40 harbours");
    expect(html).toContain("Read 3 documents and 1 merged pull request.");
    expect(html).toContain("Read now");
    expect(html).toContain("Remove its facts");
    expect(html.match(/role="switch"[^>]*aria-checked="true"/gu)).toHaveLength(2);
  });

  it("offers no read while reading is off or one runs, and still the undo", () => {
    expect(render({ ...list(added), enabled: false })).not.toContain("Read now");
    expect(render({ ...list(added), enabled: false })).toContain("Remove its facts");
    expect(render(list({ ...added, requestedAt: "now" }))).not.toContain("Read now");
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
    expect(text(repository({ requestedAt: "now" }))).toContain("Reading");
    expect(text(added)).toBe("2 facts added to your profile · 2 May");
    expect(text({ ...added, facts: [] })).toContain("none of its facts are in your profile now");
    expect(
      text(repository({ lastRead: { at: "2026-05-02T10:00:00Z", outcome: "consent-required" } })),
    ).toContain("OpenAI");
    expect(readDetailText(added)).toContain("1 passage was left out");
    expect(readDetailText(repository())).toBeUndefined();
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
