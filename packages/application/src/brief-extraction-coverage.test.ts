import { describe, expect, it } from "vitest";

import {
  briefExtractionCheckCases,
  nineResponsibilityPosting,
} from "./brief-extraction-check-case.js";
import { type BriefCoverageEntry, responsibilityCoverage } from "./brief-extraction-coverage.js";

const { text, responsibilities, qualifications } = nineResponsibilityPosting;

function kept(lines: readonly string[]): BriefCoverageEntry[] {
  return lines.map((line) => ({ kind: "responsibility", text: line, excerpt: line }));
}

function coverage(entries: readonly BriefCoverageEntry[]) {
  return responsibilityCoverage(text, responsibilities, entries);
}

describe("responsibility coverage of an extracted brief", () => {
  it("lists nine responsibilities and six qualifications in the fictional posting", () => {
    expect(responsibilities).toHaveLength(9);
    expect(qualifications).toHaveLength(6);
    for (const { line } of responsibilities) expect(text).toContain(`- ${line}`);
  });

  it("passes when every listed responsibility is kept", () => {
    const result = coverage(kept(responsibilities.map(({ line }) => line)));
    expect(result.ok).toBe(true);
    expect(result.accounted.map(({ by }) => by)).toEqual(Array(9).fill("text"));
  });

  it("names the dropped responsibilities when the brief keeps four of nine", () => {
    const result = coverage(kept(responsibilities.slice(0, 4).map(({ line }) => line)));
    expect(result.ok).toBe(false);
    expect(result.unaccounted).toEqual([
      "route-measures",
      "depot-data-audit",
      "fix-ranking",
      "codebase-health",
      "team-conventions",
    ]);
  });

  it("fails nine entries that are not the nine listed responsibilities", () => {
    const invented = [
      "Mentor junior analysts in quarterly budgeting.",
      "Negotiate warehouse leases across Scandinavia.",
      "Present marketing forecasts to investors.",
      "Recruit seasonal couriers through local agencies.",
      "Translate customer contracts into Portuguese.",
    ];
    const result = coverage(
      kept([...responsibilities.slice(0, 4).map(({ line }) => line), ...invented]),
    );
    expect(result.ok).toBe(false);
    expect(result.unaccounted).toHaveLength(5);
    expect(result.unsupported).toEqual(invented);
  });

  it("accepts a paraphrase that keeps the line's words", () => {
    const entries = kept(responsibilities.slice(1).map(({ line }) => line));
    entries.push({
      kind: "responsibility",
      text: "Designing and building route-planning services which assign parcels to drivers every morning",
    });
    expect(coverage(entries).ok).toBe(true);
  });

  it("traces a merged entry to both source lines through its quote", () => {
    const [health, conventions] = responsibilities.slice(7);
    const entries = kept(responsibilities.slice(0, 7).map(({ line }) => line));
    entries.push({
      kind: "responsibility",
      text: "Own engineering quality and team conventions",
      excerpt: `${health?.line} - ${conventions?.line}`,
    });
    const result = coverage(entries);
    expect(result.ok).toBe(true);
    expect(result.accounted.slice(7).map(({ by }) => by)).toEqual(["quote", "quote"]);
  });

  it("does not count a merged entry that quotes neither line", () => {
    const entries = kept(responsibilities.slice(0, 7).map(({ line }) => line));
    entries.push({ kind: "responsibility", text: "Own engineering quality and team conventions" });
    expect(coverage(entries).unaccounted).toEqual(["codebase-health", "team-conventions"]);
  });

  it("counts a listed responsibility the brief files as a requirement", () => {
    const entries = kept(responsibilities.slice(0, 8).map(({ line }) => line));
    entries.push({ kind: "requirement", text: responsibilities[8]?.line ?? "" });
    const result = coverage(entries);
    expect(result.ok).toBe(true);
    expect(result.accounted[8]?.entryKind).toBe("requirement");
  });

  it("does not let a qualification stand in for a responsibility", () => {
    const entries: BriefCoverageEntry[] = qualifications.map((line) => ({
      kind: "requirement",
      text: line,
      excerpt: line,
    }));
    expect(coverage(entries).unaccounted).toHaveLength(9);
  });
});

describe("the longer fictional posting", () => {
  const long = briefExtractionCheckCases.long;

  it("has a real posting's shape: nine responsibilities, six qualifications, long sections", () => {
    expect(long.responsibilities).toHaveLength(9);
    expect(long.qualifications).toHaveLength(6);
    for (const { line } of long.responsibilities) expect(long.text).toContain(`- ${line}`);
    expect(long.text.length).toBeGreaterThan(4_000);
  });

  it("tells its nine responsibilities apart although several share a theme", () => {
    const entries: BriefCoverageEntry[] = long.responsibilities
      .filter(({ id }) => id !== "rota-indicators" && id !== "contract-data-review")
      .map(({ line }) => ({ kind: "responsibility", text: line, excerpt: line }));
    const result = responsibilityCoverage(long.text, long.responsibilities, entries);
    expect(result.unaccounted).toEqual(["rota-indicators", "contract-data-review"]);
  });
});
