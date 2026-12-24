import { describe, expect, it } from "vitest";

import {
  findProjectNames,
  maximumProjectsPerNamingCall,
  type ProjectNamingFact,
  projectNameModel,
  projectNamesOf,
  unnamedProjects,
} from "./project-name-suggestions.js";

const fact = (
  subjectId: string,
  field: string,
  value: string,
  quote?: string,
): ProjectNamingFact => ({
  category: "project",
  subjectId,
  field,
  value,
  provenance: [{ kind: "candidate-provided", ...(quote === undefined ? {} : { quote }) }],
});

const harbour = fact(
  "s-harbour",
  "description",
  "a booking service for small ports",
  "Harbour Desk is a booking service for small ports, built with two volunteers.",
);

describe("unnamedProjects", () => {
  it("lists a project with no name fact, with its distinct quoted passages", () => {
    const facts = [
      harbour,
      fact("s-harbour", "stack", "Postgres", harbour.provenance[0]?.quote),
      fact("s-harbour", "tests", "end-to-end tests on every booking path"),
      { ...harbour, category: "achievement", subjectId: "s-role" },
    ];

    expect(unnamedProjects(facts)).toEqual([
      {
        subjectId: "s-harbour",
        passages: [
          "Harbour Desk is a booking service for small ports, built with two volunteers.",
          "end-to-end tests on every booking path",
        ],
      },
    ]);
  });

  it("leaves out a project the profile already names", () => {
    expect(
      unnamedProjects([harbour, fact("s-harbour", "name", "Harbour Desk", "Harbour Desk is")]),
    ).toEqual([]);
  });

  it("does not take a long title-like description for a name", () => {
    const long = fact("s-harbour", "project title and summary", "x".repeat(81));

    expect(unnamedProjects([harbour, long]).map(({ subjectId }) => subjectId)).toEqual([
      "s-harbour",
    ]);
  });
});

describe("projectNamesOf", () => {
  const project = unnamedProjects([harbour])[0];
  if (project === undefined) throw new Error("fixture");
  const ids = new Map([["p1", project]]);

  it("keeps a name a passage states, in the passage's own writing, with the words around it", () => {
    expect(projectNamesOf({ names: [{ id: "p1", name: "harbour  desk" }] }, ids)).toEqual([
      {
        subjectId: "s-harbour",
        name: "Harbour Desk",
        quote: "Harbour Desk is a booking service for small ports, built with two volunteers.",
      },
    ]);
  });

  it("quotes a long passage from a whole word to a whole word (#4060)", () => {
    const passages = [`${"seaworthy ".repeat(20)}Tide Tables ${"planning ".repeat(60)}`];
    const [found] = projectNamesOf(
      { names: [{ id: "p1", name: "Tide Tables" }] },
      new Map([["p1", { subjectId: "s-tide", passages }]]),
    );
    expect(found?.quote).toMatch(/^(seaworthy )+Tide Tables( planning)+$/u);
    expect(found?.quote.length).toBeLessThanOrEqual(300);
  });

  it("drops a name no passage of that project states", () => {
    expect(projectNamesOf({ names: [{ id: "p1", name: "Port Planner" }] }, ids)).toEqual([]);
  });

  it("drops part of a longer word, an unknown project and a second answer for one project", () => {
    expect(
      projectNamesOf(
        {
          names: [
            { id: "p1", name: "Harb" },
            { id: "p9", name: "Harbour Desk" },
            { id: "p1", name: "Harbour Desk" },
            { id: "p1", name: "booking service" },
          ],
        },
        ids,
      ).map(({ name }) => name),
    ).toEqual(["Harbour Desk"]);
  });

  it("drops a whole passage copied as a name and a name past the length bound", () => {
    const short = { subjectId: "s-short", passages: ["Tide Tables"] };
    const wordy = { subjectId: "s-wordy", passages: [`${"word ".repeat(30)}end of the entry`] };

    expect(
      projectNamesOf(
        {
          names: [
            { id: "p1", name: "Tide Tables" },
            { id: "p2", name: "word ".repeat(20).trim() },
          ],
        },
        new Map([
          ["p1", short],
          ["p2", wordy],
        ]),
      ),
    ).toEqual([]);
  });

  it("answers nothing for a malformed output", () => {
    expect(projectNamesOf(null, ids)).toEqual([]);
    expect(projectNamesOf({ names: "Harbour Desk" }, ids)).toEqual([]);
    expect(projectNamesOf({ names: [null, { id: 1, name: 2 }] }, ids)).toEqual([]);
  });
});

describe("findProjectNames", () => {
  const options = (output: unknown, requests: unknown[] = []) => ({
    executor: {
      execute: async (request: unknown) => {
        requests.push(request);
        return { output };
      },
    } as never,
    model: projectNameModel(),
    dataPolicy: {
      allowTransmission: true,
      allowedCompanies: ["anthropic"],
      sensitiveData: true,
      sensitiveDataAcknowledged: true,
    } as never,
    contextId: "profile-1",
  });

  it("makes no call when every project is named", async () => {
    const requests: unknown[] = [];

    expect(await findProjectNames(options({}, requests), [])).toEqual({
      proposals: [],
      unnamed: 0,
      read: 0,
    });
    expect(requests).toEqual([]);
  });

  it("sends short ids and passages only, and maps the answer back to the subject", async () => {
    const requests: { input: { projects: { id: string; passages: string[] }[] } }[] = [];
    const found = await findProjectNames(
      options({ names: [{ id: "p1", name: "Harbour Desk" }] }, requests),
      [harbour],
    );

    expect(found.proposals.map(({ subjectId, name }) => [subjectId, name])).toEqual([
      ["s-harbour", "Harbour Desk"],
    ]);
    expect(requests[0]?.input.projects).toEqual([
      {
        id: "p1",
        passages: ["Harbour Desk is a booking service for small ports, built with two volunteers."],
      },
    ]);
    expect(JSON.stringify(requests[0]?.input)).not.toContain("s-harbour");
  });

  it("reads at most the bound of projects and cuts a long project's passages", async () => {
    const requests: { input: { projects: { passages: string[] }[] } }[] = [];
    const many = Array.from({ length: maximumProjectsPerNamingCall + 5 }, (_, index) =>
      fact(`s-${index}`, "description", "work", `Entry ${index} ${"long ".repeat(900)}`),
    );
    const found = await findProjectNames(options({ names: [] }, requests), many);

    expect(found).toMatchObject({
      unnamed: maximumProjectsPerNamingCall + 5,
      read: maximumProjectsPerNamingCall,
    });
    expect(requests[0]?.input.projects).toHaveLength(maximumProjectsPerNamingCall);
    expect(requests[0]?.input.projects[0]?.passages.join("").length).toBe(3_000);
  });

  it("uses the economy model with thinking off", () => {
    const model = projectNameModel();

    expect(model.modelId).toBe("claude-haiku-5-5");
    expect(model.promptTemplateVersion).toBe("project-names-v1");
    if (model.profile !== undefined) {
      expect(model.profile.runtime.thinking).toEqual({ mode: "disabled" });
    }
  });
});
