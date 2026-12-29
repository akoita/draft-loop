import { describe, expect, it } from "vitest";
import { createLineCheck } from "./line-check.js";

// An invented career.
const evidence = [
  {
    id: "p1",
    text: "Led the billing migration at Northwind for a team of four. 1,250,000 invoices moved in March 2021.",
  },
  { id: "p2", text: "Wrote the pricing service in Kotlin, used by the sales analysts." },
];

describe("line check", () => {
  const check = createLineCheck(evidence);

  it("accepts a true French line drawn from English evidence", () => {
    const { refused, questions } = check({
      text: "Pilotage de la migration de facturation : 1 250 000 factures en mars 2021, équipe de quatre personnes.",
      sources: ["p1"],
    });
    expect(refused).toEqual([]);
    expect(questions).toEqual([]);
  });

  it("refuses a figure that is nowhere in the evidence, and says which", () => {
    const { refused } = check({ text: "Moved 1,350,000 invoices.", sources: ["p1"] });
    expect(refused).toMatchObject([{ kind: "number", value: "1,350,000" }]);
  });

  it("asks a reader about a name the evidence does not hold", () => {
    const { refused, questions } = check({
      text: "Led the billing migration at Contoso.",
      sources: ["p1"],
    });
    expect(refused).toEqual([]);
    expect(questions).toMatchObject([{ kind: "name", value: "Contoso" }]);
  });

  it("takes a job's name and dates from the heading above the cited passage", () => {
    const underHeading = createLineCheck([
      { id: "h1", text: "### Northwind — Billing Lead — March 2021 to May 2022" },
      { id: "p1", text: "Moved the invoices to the new system.", under: ["h1"] },
      { id: "h2", text: "### Contoso — Analyst — June 2022 to present" },
    ]);
    const text = "Moved the invoices at Northwind to the new system from March 2021.";
    expect(underHeading({ text, sources: ["p1"] })).toEqual({
      refused: [],
      questions: [],
      headings: ["h1"],
      found: [],
    });
    const other = underHeading({ text: "Moved the invoices at Contoso.", sources: ["p1"] });
    expect(other.headings).toEqual([]);
    expect(other.questions).toMatchObject([{ kind: "name", value: "Contoso" }]);
    expect(other.found).toEqual([]);
  });

  it("finds the passage a line forgot to cite, without borrowing from another job", () => {
    const twoJobs = createLineCheck([
      { id: "h1", text: "### Northwind — Billing Lead" },
      { id: "p1", text: "Moved the invoices to the new system.", under: ["h1"] },
      { id: "p2", text: "The move cut errors by 40% with Kafka.", under: ["h1"] },
      { id: "h2", text: "### Contoso — Analyst" },
      { id: "p3", text: "Cut costs by 15% and 25% with Spark.", under: ["h2"] },
      { id: "p4", text: "Later cut them by 25% again.", under: ["h2"] },
    ]);
    const found = (text: string) => twoJobs({ text, sources: ["p1"] }).found;
    expect(found("Moved the invoices with Kafka, with 40% fewer errors.")).toEqual(["p2"]);
    // The only passage with this figure; the reader then judges what it speaks of.
    expect(found("Moved the invoices and cut costs by 15%.")).toEqual(["p3"]);
    expect(found("Moved the invoices and cut costs by 25%.")).toEqual([]);
    expect(found("Moved the invoices with Spark.")).toEqual([]);
  });

  it("refuses a line that cites no passage", () => {
    expect(check({ text: "Led the migration.", sources: [] }).refused).toMatchObject([
      { kind: "no-source" },
    ]);
  });

  it("reads months, grouped numbers and counted words alike in French and English", () => {
    const { refused, questions } = check({
      text: "Quatre personnes, 1.250.000 factures, Mars 2021.",
      sources: ["p1"],
    });
    expect([...refused, ...questions]).toEqual([]);
  });

  it("refuses a date and an address the evidence does not hold", () => {
    const { refused } = check({
      text: "Billing migration, April 2021, northwind.example.com",
      sources: ["p1"],
    });
    expect(refused.map(({ kind }) => kind)).toEqual(expect.arrayContaining(["address", "date"]));
  });

  it("reads an address without its scheme, its last slash or the punctuation after it", () => {
    const linked = createLineCheck([{ id: "p1", text: "Code: github.com/northwind/parcel-map" }]);
    const refusedIn = (text: string) =>
      linked({ text, sources: ["p1"] }).refused.map(({ value }) => value);
    expect(refusedIn("Parcel map, github.com/northwind/parcel-map.")).toEqual([]);
    expect(refusedIn("Parcel map: https://github.com/northwind/parcel-map/")).toEqual([]);
    expect(refusedIn("Parcel map, github.com/northwind/other.")).toEqual([
      "github.com/northwind/other",
    ]);
  });

  it("asks when a figure stands in a passage the line does not cite", () => {
    const { refused, questions } = check({
      text: "Priced 1,250,000 invoices.",
      sources: ["p2"],
    });
    expect(refused).toEqual([]);
    expect(questions).toMatchObject([{ kind: "number", value: "1,250,000" }]);
  });
});
