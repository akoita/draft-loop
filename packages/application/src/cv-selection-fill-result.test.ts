import type { DraftArtifact } from "@draft-loop/schemas";
import type { AccomplishmentLedgerEntry } from "@draft-loop/schemas/accomplishment-ledger";
import { describe, expect, it } from "vitest";

import { fillMissingSelectionEntries, type SelectionFill } from "./cv-selection-fill.js";
import { measuredResult } from "./cv-selection-fill-result.js";

// Fictional accomplishments only.
const field = (value: string) => ({
  basis: "inferred" as const,
  value,
  readsFrom: { entryIds: [], factIds: ["f"] },
});
const entry = (action: string, outcome?: string, scale?: string) =>
  ({
    action: field(action),
    outcome: outcome === undefined ? null : field(outcome),
    scale: scale === undefined ? null : field(scale),
  }) as Pick<AccomplishmentLedgerEntry, "action" | "outcome" | "scale">;
const cites = (excerpt: string) => [{ sourcePath: "career-profile/source/s", excerpt }];

const action = "Ran the harbour replay suite and reported the results.";
const outcome = "All 40 recorded voyages were replayed without a mismatch.";
const evidence = cites("Replayed 40 of 40 voyages, no mismatch.");

describe("the measured result of an added line (#4110)", () => {
  it("gives the outcome, else the scale, when the cited passages show its figures", () => {
    expect(measuredResult(entry(action, outcome), evidence)).toBe(outcome);
    expect(measuredResult(entry(action, "It went well.", outcome), evidence)).toBe(outcome);
  });

  it("leaves out a result that is unshown, unmeasured, already said, a fragment or too long", () => {
    expect(measuredResult(entry(action, outcome), cites("Replayed the voyages."))).toBeUndefined();
    expect(
      measuredResult(entry(action, "The suite now runs before every release."), evidence),
    ).toBeUndefined();
    expect(measuredResult(entry("Replayed all 40 voyages", outcome), evidence)).toBeUndefined();
    expect(measuredResult(entry(action, "40 recorded voyages"), evidence)).toBeUndefined();
    expect(measuredResult(entry(`${action} `.repeat(5), outcome), evidence)).toBeUndefined();
  });

  it("states it after the action, in the line and in its claim", () => {
    const draft = {
      id: "artifact-1",
      language: "en",
      sections: [
        {
          id: "experience",
          kind: "experience",
          title: "Experience",
          blocks: [
            {
              id: "r",
              type: "paragraph",
              text: "Engineer | Sample Freight SAS | 2020 to 2022",
              claimIds: [],
            },
            { id: "b", type: "bullet", text: "Automated the nightly pipelines.", claimIds: [] },
          ],
        },
      ],
      claims: [],
    } as unknown as DraftArtifact;
    const fill = {
      id: "a",
      action: field(action),
      employer: "Sample Freight SAS",
      evidence,
      result: outcome,
    } as unknown as SelectionFill;
    const { artifact } = fillMissingSelectionEntries(draft, [fill]);
    const text = `${action} ${outcome}`;
    expect(artifact.sections[0]?.blocks.at(-1)?.text).toBe(text);
    expect(artifact.claims.at(-1)?.text).toBe(text);
  });
});
