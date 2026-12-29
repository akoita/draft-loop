import type { RepositoryDocument } from "@draft-loop/ingestion/github-repository";
import { CallCostBudgetError } from "@draft-loop/orchestrator";
import { describe, expect, it } from "vitest";
import {
  checkedRepositoryFacts,
  extractRepositoryFacts,
  repositoryFactsModel,
  statedProjectStatus,
  workPeriodFacts,
} from "./repository-fact-extraction.js";

const readme: RepositoryDocument = {
  kind: "document",
  label: "README.md",
  url: "https://github.com/ada-example/tidemark/blob/main/README.md",
  text: "# Tidemark\n\nTidemark serves **offline tide tables** to 40 harbours through a Postgres cache. Status: alpha, deployed to staging only.",
};
const pull = (byPerson: boolean): RepositoryDocument => ({
  kind: "pull-request",
  label: "pull request #7",
  url: "https://github.com/ada-example/tidemark/pull/7",
  text: "Add nightly evaluation of the tide forecasts against 12 stations",
  byPerson,
  date: "2026-04-07",
});
const documents = new Map([
  ["d1", readme],
  ["d2", pull(true)],
  ["d3", pull(false)],
]);
const fact = (extra: object = {}) => ({
  about: "project",
  kind: "feature",
  statement: "Serves offline tide tables to 40 harbours.",
  status: "alpha",
  source: "d1",
  quote: "Tidemark serves offline tide tables to 40 harbours through a Postgres cache",
  ...extra,
});
const check = (...facts: unknown[]) =>
  checkedRepositoryFacts({ projectName: "Tidemark", facts }, documents, "tidemark");

describe("the facts kept from a repository (#4201)", () => {
  it("keeps a fact with its exact words, its source and the status stated beside it", () => {
    expect(check(fact())).toEqual({
      projectName: "Tidemark",
      refused: {},
      facts: [
        {
          about: "project",
          kind: "feature",
          statement: "Serves offline tide tables to 40 harbours.",
          status: "alpha",
          quote: "Tidemark serves offline tide tables to 40 harbours through a Postgres cache",
          source: { label: "README.md", url: readme.url },
        },
      ],
    });
  });

  it.each([
    [
      "words that are not there",
      { quote: "Tidemark serves live tide tables to harbours" },
      "quote-not-found",
    ],
    ["an unknown document", { source: "d9" }, "quote-not-found"],
    [
      "another figure",
      { statement: "Serves offline tide tables to 400 harbours." },
      "not-in-quote",
    ],
    [
      "a name the quote lacks",
      { statement: "Serves offline tide tables with Redis." },
      "not-in-quote",
    ],
    [
      "a figure from elsewhere on the page",
      {
        statement: "Serves offline tide tables to 40 harbours.",
        quote: "Tidemark serves offline tide tables",
      },
      "not-in-quote",
    ],
    ["another claim", { statement: "Improves safety for sailors everywhere." }, "not-in-quote"],
    [
      "a part the quote does not say",
      { statement: "Serves offline tide tables to 40 harbours, with automatic storm warnings." },
      "not-in-quote",
    ],
    ["something planned", { status: "planned" }, "planned"],
    ["the person's part from a README", { about: "person" }, "not-the-persons"],
    ["no statement", { statement: 3 }, "malformed"],
  ])("refuses %s", (_case, extra, reason) => {
    expect(check(fact(extra))).toMatchObject({ facts: [], refused: { [reason]: 1 } });
  });

  it("drops a status the document does not state and a repeated fact", () => {
    const found = check(fact({ status: "beta" }), fact());
    expect(found.facts.map(({ status }) => status)).toEqual(["unstated"]);
    expect(found.refused).toEqual({ repeated: 1 });
  });

  it("passes on which known fact a new one updates", () => {
    const [plain, updating] = [fact({ replaces: " " }), fact({ replaces: "Serves 35  harbours" })];
    expect(check(plain).facts[0]).not.toHaveProperty("replaces");
    expect(check(updating).facts[0]?.replaces).toBe("Serves 35 harbours");
  });

  it("takes the person's part only from a pull request they opened", () => {
    const own = {
      about: "person",
      kind: "quality",
      statement: "Added a nightly evaluation of the tide forecasts against 12 stations.",
      status: "unstated",
      quote: pull(true).text,
    };
    const found = check(fact({ ...own, source: "d2" }), fact({ ...own, source: "d3" }));
    expect(found.facts).toMatchObject([{ kind: "contribution", source: { date: "2026-04-07" } }]);
    expect(found.refused).toEqual({ "not-the-persons": 1 });
  });

  it("accepts a name written elsewhere on the quoted page", () => {
    const statement = "Serves offline tide tables from the Postgres store.";
    const found = check(fact({ statement, quote: "Tidemark serves offline tide tables" }));
    expect(found.facts).toMatchObject([{ statement }]);
  });

  it("takes a framework from a package file, whose path names the application", () => {
    const packages = new Map<string, RepositoryDocument>([
      [
        "d1",
        {
          kind: "package",
          label: "apps/studio/package.json",
          url: "https://github.com/ada-example/tidemark/blob/main/apps/studio/package.json",
          text: '{ "dependencies": { "react": "^19.0.0", "react-dom": "^19.0.0" } }',
        },
      ],
    ]);
    const found = checkedRepositoryFacts(
      {
        projectName: "tidemark",
        facts: [
          fact({ statement: "Builds the studio with React.", quote: '"react": "^19.0.0"' }),
          fact({ statement: "Builds the studio with Vue.", quote: '"react": "^19.0.0"' }),
        ],
      },
      packages,
      "tidemark",
    );
    expect(found.facts.map(({ statement }) => statement)).toEqual([
      "Builds the studio with React.",
    ]);
    expect(found.refused).toEqual({ "not-in-quote": 1 });
  });

  it("drops what no CV would mention and marks what could stand alone", () => {
    expect(check(fact({ worth: "minor" })).refused).toEqual({ minor: 1 });
    expect(check(fact({ worth: "strong" })).facts[0]?.worth).toBe("strong");
    expect(check(fact({ worth: "useful" })).facts[0]).not.toHaveProperty("worth");
  });

  it("states the whole project's status once, from its README", () => {
    const say = (text: string, label = "README.md") =>
      statedProjectStatus([{ ...readme, label, text }]);
    expect(say("> **Alpha software.** Tested.")).toMatchObject({
      statement: "Is at the alpha stage",
      quote: "Alpha software",
    });
    expect(say("![x](badge/status-beta-f59e0b)")?.statement).toBe("Is at the beta stage");
    expect(say("Sorts names in alpha order.")).toBeUndefined();
    expect(say("Alpha software", "docs/old.md")).toBeUndefined();
  });

  it("falls back to the repository's name when the documents never write the answered one", () => {
    const found = checkedRepositoryFacts({ projectName: "Tide Titan", facts: [] }, documents, "tm");
    expect(found.projectName).toBe("tm");
    expect(checkedRepositoryFacts(null, documents, "tm").facts).toEqual([]);
  });

  it("says when the person worked on it, and never how many commits they made (#4356)", () => {
    const say = (firstCommit?: string, lastCommit?: string) =>
      workPeriodFacts(
        { login: "ada-example", commits: 1200, firstCommit, lastCommit } as never,
        "https://github.com/ada-example/tidemark",
      ).map(({ statement }) => statement);
    expect(say("2026-01-02", "2026-05-01")).toEqual(["Worked on it from January 2026 to May 2026"]);
    expect(say("2026-05-01", "2026-05-31")).toEqual(["Worked on it in May 2026"]);
    expect(say()).toEqual([]);
    expect(workPeriodFacts(undefined, "")).toEqual([]);
  });

  it("reads large material in parts, tells each call what is known, and stops at the cap", async () => {
    const inputs: { known: string[]; documents: { label: string }[] }[] = [];
    const read = (failure?: Error) =>
      extractRepositoryFacts(
        {
          executor: {
            execute: async ({ input }: { input: (typeof inputs)[number] }) => {
              if (inputs.length === 1 && failure !== undefined) throw failure;
              inputs.push(input);
              return { output: { projectName: "Tidemark", facts: [fact({ source: "d2" })] } };
            },
          } as never,
          model: repositoryFactsModel(),
          dataPolicy: {} as never,
          contextId: "c",
        },
        {
          repository: { name: "ada-example/tidemark", description: "", topics: [] },
          documents: [{ ...pull(true), text: "Tide forecasts. ".repeat(3_500) }, readme],
          leftOut: 0,
        } as never,
        ["Known already"],
      );
    const found = await read();
    expect(inputs.map(({ documents: sent }) => sent.map(({ label }) => label))).toEqual([
      ["README.md"],
      ["pull request #7"],
    ]);
    expect(inputs[1]?.known).toEqual(["Known already", found.facts[0]?.statement]);
    expect(found).toMatchObject({ projectName: "Tidemark", refused: { "quote-not-found": 1 } });
    inputs.length = 0;
    expect(await read(new CallCostBudgetError(1, 0))).toMatchObject({
      partial: true,
      facts: [{ kind: "feature" }, { statement: "Is at the alpha stage" }],
    });
    inputs.length = 0;
    await expect(read(new Error("Provider down"))).rejects.toThrow("Provider down");
  });

  it("sends the documents as data in one call, and makes none without a document", async () => {
    const requests: { input: unknown; maxOutputTokens?: number }[] = [];
    const run = (texts: readonly RepositoryDocument[]) =>
      extractRepositoryFacts(
        {
          executor: {
            execute: async (request: never) => {
              requests.push(request);
              return { output: { projectName: "Tidemark", facts: [fact()] } };
            },
          } as never,
          model: repositoryFactsModel(),
          dataPolicy: {} as never,
          contextId: "c",
        },
        {
          repository: { name: "ada-example/tidemark", description: "", topics: [] },
          documents: texts,
          leftOut: 0,
        } as never,
        ["Known already"],
      );
    expect((await run([])).facts).toEqual([]);
    expect(requests).toHaveLength(0);
    expect((await run([readme])).facts).toHaveLength(2);
    expect(requests).toMatchObject([
      { input: { known: ["Known already"], documents: [{ id: "d1" }] }, maxOutputTokens: 12_000 },
    ]);
  });
});
