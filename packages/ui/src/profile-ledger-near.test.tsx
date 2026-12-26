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

  // Fictional: a French CV line over accomplishments kept in English (the case of a French job ad).
  const english = [
    entry("t1", "Introduced unit and functional tests in the API"),
    entry("t2", "Wrote the project's official report"),
    entry("t3", "Ran scoping meetings with Norvane executives on the ORBIT deployment"),
    entry("t4", "Tuned the nightly batch of the pricing engine"),
    entry("t5", "Hired two interns for the data team"),
  ];

  it("finds English accomplishments from a French line, and the reverse", () => {
    expect(
      ledgerEntriesNear(
        english,
        "Reprend VELA, projet européen : tests unitaires et fonctionnels sur l'API, rédaction du rapport officiel du projet.",
      ).toSorted(),
    ).toEqual(["t1", "t2"]);
    expect(
      ledgerEntriesNear(
        english,
        "Réunions de cadrage avec des dirigeants de Norvane sur le déploiement d'ORBIT",
      ),
    ).toEqual(["t3"]);
    expect(
      ledgerEntriesNear(
        [entry("f1", "Rédaction du rapport officiel du projet"), entry("f2", "Vente de meubles")],
        "Wrote the official report of the project",
      ),
    ).toEqual(["f1"]);
  });

  it("puts the accomplishments of the line's own job first", () => {
    const at = (id: string, subjectId: string) =>
      ({ ...(entry(id, "Wrote unit tests for the billing API") as object), subjectId }) as never;
    const fact = (subjectId: string, category: string, value: string) =>
      ({ id: `${subjectId}-${category}`, subjectId, category, value }) as never;
    const facts = [
      fact("old", "employer", "Norvane"),
      fact("old", "date", "2015 to 2018"),
      fact("new", "employer", "Orbit Labs"),
      fact("new", "date", "2020 to 2022"),
    ];
    const both = [at("o", "old"), at("n", "new")];
    const line = "Tests unitaires de l'API de facturation";
    expect(ledgerEntriesNear(both, line)).toEqual(["o", "n"]);
    expect(
      ledgerEntriesNear(both, line, {
        jobHeader: "Orbit Labs | Engineer | Jan 2020 to May 2022",
        facts,
      })[0],
    ).toBe("n");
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
    expect(html).toContain("No accomplishment in your list matches this line.");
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
