import { describe, expect, it } from "vitest";

import { createFixtureReviewState, type ReviewSection, reduceReviewState } from "./model.js";
import {
  addedLineAnchor,
  addedLinePlaces,
  additionIdForEntry,
  draftRoles,
  jobHeaderOf,
  similarDraftLine,
} from "./review-added-line.js";

const bullet = (id: string, text = "Did synthetic work.") =>
  ({ id, type: "bullet", text, claimIds: [] }) as const;
const header = (id: string, text: string) =>
  ({ id, type: "paragraph", text, claimIds: [] }) as const;

const sections: readonly ReviewSection[] = [
  { id: "summary", title: "Summary", kind: "summary", blocks: [header("s1", "Engineer.")] },
  {
    id: "experience",
    title: "Experience",
    kind: "experience",
    blocks: [
      header("r1", "Staff Engineer, Example Ledger | 2022 - Present"),
      bullet("r1b1"),
      bullet("r1b2"),
      {
        ...bullet("candidate-added-x"),
        added: { additionId: "x", afterBlockId: "r1b2" },
      },
      header("r2", "Engineer, Sample Freight | 2018 - 2022"),
      bullet("r2b1"),
      header("r3", "Intern, Sample Freight | 2017"),
    ],
  },
  { id: "education", title: "Education", kind: "education", blocks: [header("e1", "A degree.")] },
];

describe("jobHeaderOf", () => {
  it("names the dated job a line is under, through a project told inside it", () => {
    const job = "Example Ledger | Staff Engineer | 2022 - Present";
    const nested: readonly ReviewSection[] = [
      {
        id: "experience",
        title: "Experience",
        kind: "experience",
        blocks: [
          bullet("loose"),
          header("j", job),
          bullet("j1"),
          header("p", "Orbit | a side tool"),
          bullet("p1"),
        ],
      },
      { id: "skills", title: "Skills", kind: "skills", blocks: [bullet("k1")] },
    ];
    expect(jobHeaderOf(nested, "j1")).toBe(job);
    expect(jobHeaderOf(nested, "p1")).toBe(job);
    expect(jobHeaderOf(nested, "loose")).toBeUndefined();
    expect(jobHeaderOf(nested, "k1")).toBeUndefined();
  });
});

describe("addedLineAnchor", () => {
  it("follows the last bullet of the role that shares the most words with the entry's role", () => {
    expect(addedLineAnchor(sections, "Engineer at Sample Freight (2018-2022)")).toEqual({
      afterBlockId: "r2b1",
      roleHeader: "Engineer, Sample Freight | 2018 - 2022",
    });
  });

  it("never anchors on a line recorded in this review, and follows a role with no bullet", () => {
    expect(addedLineAnchor(sections, "Staff Engineer, Example Ledger")?.afterBlockId).toBe("r1b2");
    expect(addedLineAnchor(sections, "Intern 2017")?.afterBlockId).toBe("r3");
  });

  it("falls back to the end of Experience, then to the end of the draft", () => {
    expect(addedLineAnchor(sections, "Unrelated Bakery")).toEqual({ afterBlockId: "r3" });
    expect(addedLineAnchor([sections[0] as ReviewSection], "Unrelated Bakery")).toEqual({
      afterBlockId: "s1",
    });
    expect(addedLineAnchor([], "Anything")).toBeNull();
  });
});

describe("a draft whose roles are loosely laid out (#3889)", () => {
  const loose: readonly ReviewSection[] = [
    {
      id: "experience",
      title: "Experience",
      kind: "experience",
      blocks: [
        header("h1", "Independent | Example R&D | Jun 2024 to present, Sampletown"),
        header("h1intro", "Own platform work since June 2024."),
        bullet("a1", "Built a Python agent runtime with Sampletool adapters."),
        header("h2", "Example Consulting, assignments in bank teams"),
        bullet("b1", "Fixed the LEDGERDEMO traceability prototype after its audit."),
        bullet("b2", "Deployed the Samplex research project across three pilots."),
        header("loose1", "Education: a degree, 2008 to 2009."),
        header("loose2", "Skills: Python, Go."),
      ],
    },
  ];

  it("keeps the introduction in its role and leaves loose text out of the roles", () => {
    expect(draftRoles(loose).map(({ header: text, afterBlockId }) => [text, afterBlockId])).toEqual(
      [
        ["Independent | Example R&D | Jun 2024 to present, Sampletown", "a1"],
        ["Example Consulting, assignments in bank teams", "b2"],
      ],
    );
  });

  it("puts a line under the role whose lines name the same product", () => {
    const places = addedLinePlaces(
      loose,
      "Nodes run as services",
      "Set up Samplemon supervision for LEDGERDEMO with Samplekey sign-in",
    );
    expect(places?.matched).toBe(true);
    expect(places?.suggested.afterBlockId).toBe("b2");
    expect(places?.options).toHaveLength(2);
  });

  it("puts a line under the role of the same years, after its last line", () => {
    expect(addedLineAnchor(loose, "A side project · 2025", "Wrote a parser.")?.afterBlockId).toBe(
      "a1",
    );
  });

  it("suggests the last role, never the loose text after it, when nothing matches", () => {
    const places = addedLinePlaces(loose, "Unrelated Bakery", "Baked bread.");
    expect(places?.matched).toBe(false);
    expect(places?.suggested.afterBlockId).toBe("b2");
  });

  it("finds a line of the draft that already says the same", () => {
    expect(
      similarDraftLine(loose, "Fixed the LEDGERDEMO traceability prototype following an audit"),
    ).toBe("Fixed the LEDGERDEMO traceability prototype after its audit.");
    expect(
      similarDraftLine(loose, "Negotiated supplier contracts in three countries"),
    ).toBeUndefined();
  });
});

describe("additionIdForEntry", () => {
  it("gives one safe id per entry", () => {
    const id = additionIdForEntry("entry:with/odd chars é");
    expect(id).toMatch(/^e-[0-9a-f]{16}$/u);
    expect(additionIdForEntry("entry:with/odd chars é")).toBe(id);
    expect(additionIdForEntry("entry-2")).not.toBe(additionIdForEntry("entry-3"));
  });
});

describe("the fixture host's added lines", () => {
  it("adds a line after its block once, rewords it in place and removes it", () => {
    const initial = createFixtureReviewState();
    const first = initial.artifact.sections[0]?.blocks[0];
    if (first === undefined) throw new Error("The fixture has no block.");
    const add = (text: string) =>
      ({
        type: "add-line",
        additionId: "e-1",
        profileId: "profile-1",
        entryId: "entry-1",
        afterBlockId: first.id,
        text,
      }) as const;

    const added = reduceReviewState(reduceReviewState(initial, add("First.")), add("Reworded."));
    const blocks = added.artifact.sections[0]?.blocks ?? [];
    expect(blocks.filter((block) => block.added !== undefined)).toHaveLength(1);
    expect(blocks[1]).toMatchObject({
      id: "candidate-added-e-1",
      type: "bullet",
      text: "Reworded.",
      added: { additionId: "e-1", afterBlockId: first.id, entryId: "entry-1" },
    });

    const removed = reduceReviewState(added, { type: "remove-added-line", additionId: "e-1" });
    expect(removed.artifact.sections).toEqual(initial.artifact.sections);
  });
});
