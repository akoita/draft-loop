import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ProfileLedgerView } from "./profile-ledger.js";
import {
  findingAccomplishmentLine,
  LedgerNearContext,
  ledgerEntriesNear,
  maximumNearLedgerEntries,
} from "./profile-ledger-near.js";

// Fictional accomplishments only.
const entry = (id: string, action: string) =>
  ({
    id,
    subjectId: "s",
    roleFactIds: [],
    action: { value: action },
    part: { value: "led" },
    skills: [],
    strength: "activity-only",
  }) as never;

const entries = [
  entry("e1", "Built the supervision interface for nightly batch jobs"),
  entry("e2", "Evolved the supervision interface used by the batch operators"),
  entry("e3", "Ran the on-call rota for the payments team"),
];

describe("the accomplishments behind a line (#3859)", () => {
  it("finds the entries a CV line rewords, closest first", () => {
    const line = "Built a supervision interface for the nightly batch jobs of the platform";
    expect(ledgerEntriesNear(entries, line)).toEqual(["e1", "e2"]);
  });

  it("finds a long entry from a short line", () => {
    const long = entry(
      "e9",
      "Contributed to the supervision interface rewrite by adding batch retries and alert routing",
    );
    expect(ledgerEntriesNear([long], "Rewrote the supervision interface")).toEqual(["e9"]);
  });

  it("matches nothing on one shared word or an empty line", () => {
    expect(ledgerEntriesNear(entries, "Led the payments migration")).toEqual([]);
    expect(ledgerEntriesNear(entries, "")).toEqual([]);
  });

  it("opens at most a handful of entries", () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      entry(`m${index}`, "Built the supervision interface for nightly batch jobs"),
    );
    expect(ledgerEntriesNear(many, "supervision interface nightly batch jobs")).toHaveLength(
      maximumNearLedgerEntries,
    );
  });

  it("reads a finding's line from its quote, its claim, then a left-out accomplishment", () => {
    expect(
      findingAccomplishmentLine(
        {
          code: "selection-entry-missing",
          message:
            'The draft leaves out an accomplishment: "Ran the on-call rota for the payments team". Add it.',
        },
        "A claim",
      ),
    ).toBe("Ran the on-call rota for the payments team");
    expect(
      findingAccomplishmentLine(
        { code: "unsupported-claim", message: "The claim overstates ownership." },
        "Built the interface",
      ),
    ).toBe("Built the interface");
    expect(
      findingAccomplishmentLine({
        code: "coverage-omitted-accomplishment",
        message: " The CV leaves out the billing migration. ",
      }),
    ).toBe("The CV leaves out the billing migration.");
  });

  it("has no line for a finding that is not about an accomplishment (#3867)", () => {
    expect(
      findingAccomplishmentLine({
        code: "required-section-evidence-omitted",
        message:
          "The draft leaves out the Education section although your career evidence supports it.",
      }),
    ).toBeNull();
  });

  const render = (text: string) =>
    renderToStaticMarkup(
      <LedgerNearContext.Provider value={{ text, clear: () => undefined }}>
        <ProfileLedgerView
          view={{
            ledger: {
              version: 1,
              profileVersion: 1,
              createdAt: "2026-12-13T08:00:00.000Z",
              entries,
              patterns: [],
            },
            stale: false,
            reviewedVersion: 1,
          }}
          facts={[]}
          reviewed={true}
          busy={false}
          problem={undefined}
          onBuild={() => undefined}
        />
      </LedgerNearContext.Provider>,
    );

  it("shows only the closest accomplishments, with the line and a way back", () => {
    const html = render("Built a supervision interface for nightly batch jobs");
    expect(html).toContain("The accomplishments closest to this line");
    expect(html).toContain("Show all 3 accomplishments");
    expect(html).toContain("Evolved the supervision interface");
    expect(html).not.toContain("on-call rota");
  });

  it("says so when no accomplishment is worded like the line", () => {
    const html = render("Negotiated supplier contracts across three countries");
    expect(html).toContain("No accomplishment in your list is worded like this line.");
    expect(html).not.toContain("No accomplishment matches.");
  });
});

describe("the review's link to the accomplishments behind a finding (#3859)", () => {
  it("is offered on a finding only when the host can open the list", async () => {
    const { ReviewWorkspace } = await import("./review.js");
    const { createFixtureReviewState } = await import("./model.js");
    const state = createFixtureReviewState();
    const label = "Not accurate? See the accomplishments behind this";
    const without = renderToStaticMarkup(
      <ReviewWorkspace state={state} onAction={() => undefined} />,
    );
    const withLink = renderToStaticMarkup(
      <ReviewWorkspace
        state={state}
        onAction={() => undefined}
        onOpenAccomplishments={() => undefined}
      />,
    );
    expect(without).not.toContain(label);
    expect(withLink).toContain(label);
    // The draft's own link waits for a line to be opened, so the sheet stays a document.
    expect(withLink).not.toContain("block-accomplishments");
  });
});
