import {
  type AccomplishmentLedger,
  accomplishmentLedgerSchema,
} from "@draft-loop/schemas/accomplishment-ledger";
import { describe, expect, it } from "vitest";

import { checkAccomplishmentLedger } from "./accomplishment-ledger-check.js";

const sourceText =
  "Moved billing to event sourcing. Cut invoice errors by 1,200 a month for 40 clients.";
const source = {
  storeId: "store-1",
  knowledgeBaseId: "kb-1",
  sourceId: "cv",
  versionId: "cv-v1",
  kind: "candidate-provided",
} as const;

function ledger(outcome: { value: string; excerpt: string }): AccomplishmentLedger {
  return accomplishmentLedgerSchema.parse({
    schemaVersion: 1,
    id: "ledger-1",
    version: 1,
    createdAt: "2026-12-06T10:00:00.000Z",
    profile: { id: "profile-1", version: 3, checksum: "a".repeat(64) },
    entries: [
      {
        id: "a1",
        subjectId: "employment-1",
        roleFactIds: ["fact-role"],
        action: {
          basis: "quoted",
          value: "Moved billing to event sourcing",
          excerpt: "Moved billing to event sourcing",
          source,
        },
        part: {
          basis: "inferred",
          value: "led",
          readsFrom: { entryIds: [], factIds: ["fact-title"] },
        },
        scale: null,
        outcome: { basis: "quoted", ...outcome, source },
        consequence: null,
        skills: [],
        strength: "measured-outcome",
      },
    ],
    patterns: [],
  });
}

const context = {
  subjectIds: new Set(["employment-1"]),
  factIds: new Set(["fact-role", "fact-title"]),
  quoteFound: (_source: unknown, quote: string) => sourceText.includes(quote),
};

describe("accomplishment ledger check", () => {
  it("passes a ledger whose quotes, numbers and references are all in the profile", () => {
    const check = checkAccomplishmentLedger(
      ledger({
        value: "1200 fewer invoice errors a month",
        excerpt: "Cut invoice errors by 1,200 a month",
      }),
      context,
    );
    expect(check).toMatchObject({ ok: true });
  });

  it("names a number the quote lacks, a quote not in the source and unknown references", () => {
    const check = checkAccomplishmentLedger(
      ledger({
        value: "1500 fewer invoice errors",
        excerpt: "Cut invoice errors by 1,200 a month",
      }),
      { ...context, factIds: new Set(["fact-role"]), subjectIds: new Set() },
    );
    expect(check).toEqual({
      unknownSubjects: ["a1"],
      unknownFacts: ["a1.part.readsFrom.factIds.0"],
      quotesNotInSource: [],
      numbersNotInQuote: ["a1.outcome"],
      ok: false,
    });
    expect(
      checkAccomplishmentLedger(
        ledger({ value: "Fewer errors", excerpt: "Cut invoice errors to zero" }),
        context,
      ).quotesNotInSource,
    ).toEqual(["a1.outcome"]);
  });
});
