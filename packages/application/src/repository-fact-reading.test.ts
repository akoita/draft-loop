import { factUsageKey } from "@draft-loop/domain/fact-usage";
import { GithubReadError } from "@draft-loop/ingestion/github-repository";
import { CallCostBudgetError } from "@draft-loop/orchestrator";
import type { CareerRepositoriesSettings } from "@draft-loop/schemas/career-repositories";
import { describe, expect, it } from "vitest";
import { canonicalCandidateProfileVersionStaleErrorMessage } from "./candidate-profile-persistence.js";
import { readCareerRepositories, writeCareerRepositories } from "./career-repositories.js";
import type { RepositoryFact } from "./repository-fact-extraction.js";
import {
  currentCareerProfile,
  type RepositoryReadDependencies,
  readRepositoryIntoProfile,
  readRequestedRepositories,
  removeRepositoryFacts,
} from "./repository-fact-reading.js";

const root = "/workspace";
const name = "ada-example/tidemark";
const url = `https://github.com/${name}`;
const now = new Date("2026-05-02T10:00:00Z");
const fact = (statement: string, extra: Partial<RepositoryFact> = {}): RepositoryFact => ({
  about: "project",
  kind: "feature",
  statement,
  status: "unstated",
  quote: statement,
  source: { label: "README.md", url },
  ...extra,
});
const tables = fact("Serves offline tide tables to 40 harbours", { status: "alpha" });
const cited = { storeId: "s", knowledgeBaseId: "kb", sourceId: "cv", versionId: "v1" };
const held = (value: string, extra: object = {}) => ({
  id: `fact-${value.length}`,
  category: "project",
  field: "description",
  value,
  provenance: [{ ...cited, kind: "candidate-provided", quote: value }],
  ...extra,
});

function world(
  options: {
    facts?: object[];
    profile?: false;
    settings?: Partial<CareerRepositoriesSettings>;
    entry?: object;
  } = {},
) {
  const docs = new Map<string, string>();
  const settings = {
    read: async (_root: string, key: string) => docs.get(key),
    write: async (_root: string, key: string, content: string) => void docs.set(key, content),
    remove: async (_root: string, key: string) => docs.delete(key),
  };
  let profile = {
    id: "p",
    version: 1,
    status: "reviewed",
    issues: [] as { factIds: string[] }[],
    facts: options.facts ?? [held("Sailor since 2009", { category: "summary" })],
    updatedAt: "2026-05-01",
  };
  const state = {
    commit: "c1",
    answer: { projectName: "Tidemark", facts: [tables], refused: {}, costUsd: 0.08 },
    failure: undefined as Error | undefined,
    heldBack: false,
    stale: 0,
    contribution: undefined as object | undefined,
    refusal: undefined as "paused" | undefined,
  };
  const calls = {
    extract: [] as { known: readonly string[]; cap: number }[],
    read: [] as object[],
    published: [] as string[],
    errors: [] as unknown[],
  };
  const dependencies = {
    settings,
    reader: {
      head: async () => {
        if (state.failure instanceof GithubReadError) throw state.failure;
        return { commit: state.commit };
      },
      read: async (_name: string, options: object) => {
        calls.read.push(options);
        return {
          repository: { name, url, commit: state.commit, fork: false },
          contribution: state.contribution,
          documents: [{ kind: "document" }, { kind: "pull-request" }],
          leftOut: 2,
        };
      },
    },
    profile: {
      latest: async () => (options.profile === false ? undefined : { profile }),
      save: async (input: { expectedVersion: number; patch: object }) => {
        if (state.stale > 0) {
          state.stale -= 1;
          profile = { ...profile, version: profile.version + 1 };
          throw new Error(canonicalCandidateProfileVersionStaleErrorMessage);
        }
        expect(input.expectedVersion).toBe(profile.version);
        profile = { ...profile, ...input.patch, version: profile.version + 1 };
        return { profile };
      },
    },
    publish: async (_base: string, { markdown }: { markdown: string }) => {
      if (state.heldBack) return undefined;
      calls.published.push(markdown);
      return { ...cited, sourceId: "repository" };
    },
    extract: async (_material: unknown, known: readonly string[], cap: number) => {
      calls.extract.push({ known, cap });
      if (state.failure !== undefined) throw state.failure;
      return state.answer;
    },
    failedCostUsd: () => 0.03,
    refusal: async () => state.refusal,
    now: () => now,
    onError: (error: unknown) => calls.errors.push(error),
  } as unknown as RepositoryReadDependencies;
  const ready = writeCareerRepositories(settings, root, {
    schemaVersion: 1,
    enabled: true,
    logins: ["ada-example"],
    repositories: [
      { name, origin: "evidence", yours: true, enabled: true, requestedAt: "r1", ...options.entry },
    ],
    ...options.settings,
  });
  return {
    state,
    calls,
    dependencies,
    read: async () => {
      await ready;
      return readRepositoryIntoProfile(dependencies, root, name);
    },
    saved: async () => readCareerRepositories(settings, root),
    values: () => (profile.facts as { value: string }[]).map(({ value }) => value),
    profile: () => profile,
    edit: (facts: object[]) => {
      profile = { ...profile, facts, version: profile.version + 1 };
    },
  };
}

describe("reading a repository into the career profile (#4201)", () => {
  it("adds the project's name and facts, each citing a passage that stands alone", async () => {
    const at = world();
    expect(await at.read()).toEqual({ outcome: "added", added: 2, costUsd: 0.08, refused: {} });
    expect(at.values()).toEqual([
      "Sailor since 2009",
      "Tidemark",
      "Serves offline tide tables to 40 harbours (alpha)",
    ]);
    const added = at.profile().facts[2] as { provenance: { quote: string; sourceId: string }[] };
    const passage =
      "Tidemark (what the project does): Serves offline tide tables to 40 harbours (alpha). Source: README.md, checked 2026-05-02.";
    expect(added.provenance[0]).toMatchObject({ quote: passage, sourceId: "repository" });
    expect(at.calls.published[0]).toContain(passage);
    const settings = await at.saved();
    expect(settings.spend).toEqual({ month: "2026-05", usd: 0.08 });
    expect(settings.repositories[0]).toMatchObject({
      readCommit: "c1",
      lastRead: { outcome: "added", documents: 1, pullRequests: 1, leftOut: 2, added: 2 },
    });
    expect(settings.repositories[0]?.requestedAt).toBeUndefined();
    expect(settings.repositories[0]?.factKeys).toHaveLength(2);
  });

  it("asks no model for an unchanged repository and passes what it knows to a later read", async () => {
    const at = world();
    await at.read();
    expect(await at.read()).toMatchObject({ outcome: "unchanged", costUsd: 0 });
    expect(at.calls.extract).toHaveLength(1);
    at.state.commit = "c2";
    expect(await at.read()).toMatchObject({ outcome: "nothing-new", added: 0 });
    expect(at.calls.extract[1]?.known).toEqual([
      "Tidemark",
      "Serves offline tide tables to 40 harbours (alpha)",
    ]);
  });

  it("reads only what is new later, and replaces the working period along with news", async () => {
    const at = world();
    const until = (month: number) => ({
      commits: 4,
      firstCommit: "2026-01-05",
      lastCommit: `2026-0${month}-20`,
    });
    at.state.contribution = until(2);
    await at.read();
    expect(at.values()).toContain("Worked on it from January 2026 to February 2026");
    at.state.commit = "c2";
    at.state.contribution = until(3);
    expect(await at.read()).toMatchObject({ outcome: "nothing-new" });
    expect(at.calls.read[1]).toMatchObject({ since: { commit: "c1", at: now.toISOString() } });
    expect(at.values()).toContain("Worked on it from January 2026 to February 2026");

    at.state.commit = "c3";
    at.state.contribution = until(4);
    // A page read later need not name the project; the facts still join it.
    at.state.answer = {
      ...at.state.answer,
      projectName: "tidemark-repo",
      facts: [fact("Caches forecasts in Postgres")],
    };
    expect(await at.read()).toMatchObject({ outcome: "added", added: 2 });
    expect(at.values()).toEqual([
      "Sailor since 2009",
      "Tidemark",
      "Serves offline tide tables to 40 harbours (alpha)",
      "Caches forecasts in Postgres",
      "Worked on it from January 2026 to April 2026",
    ]);
    const saved = await at.saved();
    expect(saved.repositories[0]?.factKeys).toHaveLength(4);

    // A period the person took out stays out.
    at.edit(
      at.profile().facts.filter((held) => !/^Worked/u.test((held as { value: string }).value)),
    );
    at.state.commit = "c4";
    at.state.contribution = until(5);
    at.state.answer = { ...at.state.answer, facts: [fact("Warns sailors about storms")] };
    await at.read();
    expect(at.values().filter((value) => value.startsWith("Worked"))).toEqual([]);
    expect(at.values()).toContain("Warns sailors about storms");
  });

  it("lets a changed fact take the place of the one an earlier read added (#4396)", async () => {
    const at = world({
      facts: [
        held("Tidemark", { id: "n", field: "name", subjectId: "project-1" }),
        held("Syncs with 12 partner ports", { id: "own", subjectId: "project-1" }),
      ],
    });
    const answer = async (commit: string, ...facts: RepositoryFact[]) => {
      at.state.commit = commit;
      at.state.answer = { ...at.state.answer, facts };
      await at.read();
    };
    const forty = "Serves offline tide tables to 40 harbours (alpha)";
    const person = (value: string) => fact(value, { about: "person", kind: "contribution" });
    await answer(
      "c1",
      tables,
      fact("Is at the alpha stage"),
      fact("Caches tide forecasts in Postgres"),
      person("Cut loading time by 20 percent"),
    );
    await answer(
      "c2",
      fact("Serves offline tide tables to 40 harbours", { status: "live" }),
      fact("Is at the beta stage"),
      fact("Stores tide forecasts in Redis", { replaces: "Caches tide forecasts in Postgres" }),
      // Names a fact that has nothing to do with it.
      fact("Warns sailors about storms", { replaces: forty }),
      // The person's own facts: another figure is shown, and more work corrects nothing.
      fact("Syncs with 15 partner ports", { replaces: "Syncs with 12 partner ports" }),
      person("Cut loading time by 35 percent"),
    );
    expect(at.values()).toEqual([
      "Tidemark",
      "Syncs with 12 partner ports",
      "Cut loading time by 20 percent",
      "Serves offline tide tables to 40 harbours (live)",
      "Is at the beta stage",
      "Stores tide forecasts in Redis",
      "Warns sailors about storms",
    ]);
    const read = (await at.saved()).repositories[0];
    expect(read?.factKeys).toHaveLength(5);
    expect(read?.lastRead?.disagreements).toHaveLength(2);

    await answer("c3", fact("Serves offline tide tables to 60 harbours", { status: "live" }));
    expect(at.values().filter((value) => value.includes("harbours"))).toEqual([
      "Serves offline tide tables to 60 harbours (live)",
    ]);

    // One the person took out does not come back, and what it would update stays.
    at.edit(at.profile().facts.filter((entry) => !JSON.stringify(entry).includes("Redis")));
    await answer(
      "c4",
      fact("Warns pilots about storms", { replaces: "Warns sailors about storms" }),
    );
    at.edit(at.profile().facts.filter((entry) => !JSON.stringify(entry).includes("pilots")));
    await answer("c5", fact("Is at the prototype stage"));
    await answer(
      "c6",
      fact("Warns pilots about storms", { replaces: "Is at the prototype stage" }),
    );
    expect(at.values()).toContain("Is at the prototype stage");
    expect(at.values().join()).not.toMatch(/Redis|pilots|sailors/u);
  });

  it("takes out the commit count an older reading added, at no cost (#4356)", async () => {
    const at = world();
    await at.read();
    const value = "Made 4 of 90 commits; 3 of the newest 4 name an AI coding agent as co-author";
    const mine = "Made 12 commits to a friend's project";
    const count = { category: "project", field: "contribution", id: "count", provenance: [] };
    at.edit([...at.profile().facts, { ...count, value }, { ...count, id: "own", value: mine }]);
    const saved = await at.saved();
    const key = factUsageKey({ category: "project", field: "contribution", value });
    await writeCareerRepositories(at.dependencies.settings, root, {
      ...saved,
      repositories: saved.repositories.map((entry) => ({
        ...entry,
        factKeys: [...(entry.factKeys ?? []), key],
      })),
    });
    expect(await at.read()).toMatchObject({ outcome: "unchanged", costUsd: 0 });
    expect(at.values()).not.toContain(value);
    // What the person wrote is theirs.
    expect(at.values()).toContain(mine);
    const after = await at.saved();
    expect(after.repositories[0]?.factKeys).not.toContain(key);
    expect(after.removed ?? []).toEqual([]);
  });

  it("reads everything again once the reading got better, and replaces what it added", async () => {
    const at = world();
    at.state.contribution = { commits: 4, firstCommit: "2026-04-02", lastCommit: "2026-04-20" };
    await at.read();
    const older = async () => {
      const saved = await at.saved();
      await writeCareerRepositories(at.dependencies.settings, root, {
        ...saved,
        repositories: saved.repositories.map(({ readingVersion: _, ...entry }) => entry),
      });
    };
    await older();
    // A sentence the person wrote stays, whatever the reading finds.
    at.edit([...at.profile().facts, held("Repairs tide gauges", { id: "own" })]);
    const better = { ...at.state.answer, facts: [fact("Chose Postgres to cache forecasts")] };
    at.state.answer = { ...better, partial: true } as typeof better;
    await at.read();
    expect(at.values()).toContain("Serves offline tide tables to 40 harbours (alpha)");

    at.state.answer = better;
    at.state.answer.facts = [fact("Warns sailors about storms")];
    expect(await at.read()).toMatchObject({ outcome: "added" });
    expect(at.calls.extract.at(-1)?.known).toEqual([]);
    expect(at.calls.read.at(-1)).not.toHaveProperty("since");
    expect(at.values()).toEqual([
      "Sailor since 2009",
      "Tidemark",
      "Repairs tide gauges",
      "Warns sailors about storms",
      "Worked on it in April 2026",
    ]);
    const saved = await at.saved();
    expect(saved.repositories[0]?.factKeys).toHaveLength(3);
    expect(saved.removed ?? []).toEqual([]);
    expect(await at.read()).toMatchObject({ outcome: "unchanged" });
  });

  it("never brings back a fact the person removed, whoever removed it", async () => {
    const at = world();
    await at.read();
    at.edit(at.profile().facts.slice(0, 2));
    at.state.commit = "c2";
    expect(await at.read()).toMatchObject({ outcome: "nothing-new" });
    expect((await at.saved()).removed).toHaveLength(1);

    const undone = world();
    await undone.read();
    expect(await removeRepositoryFacts(undone.dependencies, root, name)).toBe(2);
    expect(undone.values()).toEqual(["Sailor since 2009"]);
    expect((await undone.saved()).repositories[0]).toMatchObject({ enabled: true, factKeys: [] });
    undone.state.commit = "c2";
    await undone.read();
    expect(undone.values()).not.toContain("Serves offline tide tables to 40 harbours (alpha)");
    expect(await removeRepositoryFacts(undone.dependencies, root, "a/unknown")).toBe(0);
  });

  it("joins the profile's own project and shows a contradiction instead of adding it", async () => {
    const at = world({
      facts: [
        held("Tidemark", { id: "n", field: "name", subjectId: "project-1" }),
        held("Serves offline tide tables to 35 harbours", { id: "t", subjectId: "project-1" }),
      ],
    });
    at.state.answer = {
      ...at.state.answer,
      facts: [tables, fact("Caches forecasts in Postgres")],
    };
    await at.read();
    expect(at.values().slice(2)).toEqual(["Caches forecasts in Postgres"]);
    expect(at.profile().facts[2]).toMatchObject({ subjectId: "project-1", category: "project" });
    expect((await at.saved()).repositories[0]?.lastRead?.disagreements).toEqual([
      {
        found: "Serves offline tide tables to 40 harbours (alpha)",
        profile: "Serves offline tide tables to 35 harbours",
      },
    ]);
  });

  it("keeps only the person's part of someone else's project", async () => {
    const at = world({ entry: { yours: false } });
    expect(await at.read()).toMatchObject({ outcome: "no-contribution" });
    expect(at.calls.extract).toHaveLength(0);
    at.state.contribution = { commits: 4, firstCommit: "2026-04-02", lastCommit: "2026-04-20" };
    expect(await at.read()).toMatchObject({ outcome: "added" });
    expect(at.values().slice(1)).toEqual(["Tidemark", "Worked on it in April 2026"]);
  });

  it("stops before a call on a pause, no profile, a switch off or the monthly cap", async () => {
    const paused = world();
    paused.state.refusal = "paused";
    expect(await paused.read()).toMatchObject({ outcome: "paused" });
    expect(await world({ profile: false }).read()).toMatchObject({ outcome: "no-profile" });
    expect(await world({ settings: { enabled: false } }).read()).toMatchObject({ outcome: "off" });
    const spent = world({ settings: { spend: { month: "2026-05", usd: 1 } } });
    expect(await spent.read()).toMatchObject({ outcome: "month-limit" });
    expect(spent.calls.extract).toHaveLength(0);
    const nearly = world({ settings: { spend: { month: "2026-05", usd: 0.9 } } });
    nearly.state.failure = new CallCostBudgetError(0.2, 0.1);
    expect(await nearly.read()).toMatchObject({ outcome: "month-limit" });
    expect(nearly.calls.extract[0]?.cap).toBeCloseTo(0.1);
    const lastMonth = world({ settings: { spend: { month: "2026-04", usd: 1 } } });
    expect(await lastMonth.read()).toMatchObject({ outcome: "added" });
  });

  it("records a failure with what it cost, and saves nothing a screening held back", async () => {
    const failed = world();
    failed.state.failure = new Error("provider down");
    expect(await failed.read()).toMatchObject({ outcome: "failed", costUsd: 0.03 });
    expect((await failed.saved()).spend?.usd).toBe(0.03);
    expect(failed.calls.errors).toHaveLength(1);
    const busy = world();
    busy.state.failure = new GithubReadError("rate-limited");
    expect(await busy.read()).toMatchObject({ outcome: "github-busy", costUsd: 0 });
    const flagged = world();
    flagged.state.heldBack = true;
    expect(await flagged.read()).toMatchObject({ outcome: "failed", costUsd: 0.08 });
    expect(flagged.values()).toEqual(["Sailor since 2009"]);
    expect((await flagged.saved()).repositories[0]?.readCommit).toBeUndefined();
  });

  it("plans again on top of an edit made while the model read, without a second call", async () => {
    const at = world();
    at.state.stale = 1;
    expect(await at.read()).toMatchObject({ outcome: "added", added: 2 });
    expect(at.calls.extract).toHaveLength(1);
  });

  it("makes every read asked for once", async () => {
    const at = world();
    await at.saved();
    const read: string[] = [];
    expect(
      await readRequestedRepositories(at.dependencies, root, (which) => read.push(which)),
    ).toBe(1);
    expect(read).toEqual([name]);
  });

  it("says which step a read is at, and nothing once it ended or was turned off", async () => {
    const at = world();
    await at.saved();
    const steps: unknown[] = [];
    const { write } = at.dependencies.settings;
    const watched = {
      ...at.dependencies,
      settings: {
        ...at.dependencies.settings,
        write: async (...input: Parameters<typeof write>) => {
          const { reading } = JSON.parse(input[2]).repositories[0];
          if (reading !== undefined) steps.push([reading.step, reading.part, reading.parts]);
          return write(...input);
        },
      },
      extract: async (...input: Parameters<RepositoryReadDependencies["extract"]>) => {
        await input[3]?.(1, 2);
        await input[3]?.(2, 2);
        return at.dependencies.extract(...input);
      },
    };
    await readRepositoryIntoProfile(watched, root, name);
    const distinct = [...new Set(steps.map((step) => JSON.stringify(step)))];
    expect(distinct).toEqual([
      '["fetching",null,null]',
      '["finding",1,2]',
      '["finding",2,2]',
      '["saving",null,null]',
    ]);
    const held = (await at.saved()).repositories[0];
    expect(held).toMatchObject({ lastRead: { outcome: "added" } });
    expect(held?.reading).toBeUndefined();
  });

  it("reads into the profile that changed last, in its newest version", () => {
    const record = (id: string, version: number, updatedAt: string) =>
      ({ profile: { id, version, updatedAt } }) as never;
    expect(
      currentCareerProfile([
        record("a", 1, "2026-01-01"),
        record("b", 1, "2026-03-01"),
        record("b", 2, "2026-03-01"),
        record("a", 2, "2026-02-01"),
      ])?.profile,
    ).toMatchObject({ id: "b", version: 2 });
  });
});
