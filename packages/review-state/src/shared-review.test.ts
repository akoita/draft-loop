import type { RunReview, RunReviewDraft } from "@draft-loop/application";
import type { ReviewShareOptions } from "@draft-loop/schemas/review-share";
import { describe, expect, it } from "vitest";

import { buildSharedReview, hiddenDetail, withoutContactDetails } from "./shared-review.js";

const block = (id: string, text: string, claimIds: readonly string[] = []) => ({
  id,
  type: "paragraph",
  text,
  edited: false,
  claimIds,
});

const draft: RunReviewDraft = {
  id: "artifact-secret-1",
  version: 3,
  createdAt: "2026-12-20T10:00:00.000Z",
  sections: [
    {
      id: "section-header",
      title: "Header",
      kind: "header",
      blocks: [
        block("b-1", "Camille Moreau | camille@example.test | +33 6 12 34 56 78 | Lyon"),
        block("b-2", "12 rue des Lilas, 69003 Lyon"),
      ],
    },
    {
      id: "section-experience",
      title: "Experience",
      kind: "experience",
      blocks: [
        block("b-3", "Led the billing rewrite, 2019 - 2023 (github.com/camille/billing)", [
          "claim-1",
        ]),
      ],
    },
  ],
  claims: [
    {
      id: "claim-1",
      text: "Led the billing rewrite",
      status: "verified",
      substantive: true,
      evidence: [
        { sourcePath: "private-notes.md", excerpt: "I led billing; ask camille@example.test" },
      ],
    },
  ],
};

const review = {
  draft,
  candidateDirection: "Mention nothing about the layoffs",
  findings: [
    {
      id: "finding-1",
      code: "unsupported_claim",
      category: "quality",
      severity: "error",
      message: "Claim claim-1 needs a number. Call 06 12 34 56 78.",
      decision: "rejected",
      rationale: "I cannot share that figure",
      claimId: "claim-1",
      sectionId: "section-experience",
      requirement: { id: "requirement-1", text: "Billing systems" },
    },
  ],
} as unknown as RunReview;

const nothing: ReviewShareOptions = {
  contactDetails: false,
  evidenceQuotes: false,
  decisions: false,
};
const build = (shows: Partial<ReviewShareOptions> = {}) =>
  buildSharedReview({
    review,
    draft,
    job: "Northwind - Billing Engineer",
    shows: { ...nothing, ...shows },
  });

describe("the copy of a review a reader sees", () => {
  it("keeps the name, the CV text and the findings, and nothing the person left off", () => {
    const copy = build();

    expect(copy.candidateName).toBe("Camille Moreau");
    expect(copy.job).toBe("Northwind - Billing Engineer");
    expect(copy.version).toBe(3);
    expect(copy.sections.map(({ blocks }) => blocks.map(({ text }) => text))).toEqual([
      ["Camille Moreau"],
      [`Led the billing rewrite, 2019 - 2023 (${hiddenDetail})`],
    ]);
    expect(copy.findings).toEqual([
      {
        id: "f1",
        code: "unsupported_claim",
        severity: "error",
        message: `Claim “Led the billing rewrite” needs a number. Call ${hiddenDetail}.`,
        sectionId: "s2",
        requirement: "Billing systems",
      },
    ]);
  });

  it("never holds an internal id, a source file, a contact detail or the person's direction", () => {
    const text = JSON.stringify(build());

    for (const secret of [
      "artifact-secret-1",
      "claim-1",
      "section-",
      "finding-1",
      "private-notes",
      "example.test",
      "Lilas",
      "Lyon",
      "layoffs",
      "cannot share",
      "rejected",
      "I led billing",
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it("adds each part only when it is switched on", () => {
    expect(build({ contactDetails: true }).sections[0]?.blocks.map(({ text }) => text)).toEqual([
      "Camille Moreau | camille@example.test | +33 6 12 34 56 78 | Lyon",
      "12 rue des Lilas, 69003 Lyon",
    ]);
    // A quote still hides the contact details the person did not share.
    expect(build({ evidenceQuotes: true }).sections[1]?.blocks[0]?.quotes).toEqual([
      `I led billing; ask ${hiddenDetail}`,
    ]);
    expect(build({ decisions: true }).findings[0]).toMatchObject({
      decision: "rejected",
      reason: "I cannot share that figure",
    });
  });

  it("names nobody when the header does not open with a name", () => {
    const [header, ...rest] = draft.sections;
    const nameless = {
      ...draft,
      sections: [{ ...header, blocks: [block("b-1", "camille@example.test")] }, ...rest],
    } as RunReviewDraft;

    const copy = buildSharedReview({ review, draft: nameless, job: null, shows: nothing });

    expect(copy.candidateName).toBeNull();
    expect(copy.sections[0]?.blocks[0]?.text).toBe(hiddenDetail);
  });
});

describe("hiding contact details in a text", () => {
  it.each([
    "camille.moreau+cv@mail.example.test",
    "+33 6 12 34 56 78",
    "06.12.34.56.78",
    "(415) 555-0132",
    "https://camille.example/cv",
    "www.camille.example",
    "linkedin.com/in/camille-moreau",
    "fr.linkedin.com/in/camille",
    "github.com/camille",
    "camille.dev/cv",
  ])("hides %s", (detail) => {
    expect(withoutContactDetails(`Reach me: ${detail} today`)).toBe(
      `Reach me: ${hiddenDetail} today`,
    );
  });

  it.each([
    "From 2019 - 2023",
    "01.2019 - 12.2023",
    "Saved 1 250 000 euros a year",
    "Node.js, ASP.NET and CI/CD",
    "Cut latency from 1200 to 300 ms",
    "Team of 12, budget 3.5 M",
  ])("keeps %s", (text) => {
    expect(withoutContactDetails(text)).toBe(text);
  });
});
