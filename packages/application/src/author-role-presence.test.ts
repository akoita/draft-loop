import { describe, expect, it } from "vitest";

import {
  missingRoleCode,
  missingRoleFindings,
  runRoleFrameLoader,
} from "./author-role-presence.js";
import { buildRoleFrame } from "./role-frame.js";

// Fictional employers and dates only.
const fact = (id: string, subjectId: string, category: string, value: string) => ({
  id,
  subjectId,
  category: category as never,
  value,
});

const frame = buildRoleFrame([
  fact("r1", "now", "role", "Lead engineer"),
  fact("e1", "now", "employer", "Northwind Traders SAS"),
  fact("d1", "now", "date", "Mar 2021 – present"),
  fact("r2", "old", "role", "Analyst"),
  fact("e2", "old", "employer", "Société Générique"),
  fact("d2", "old", "date", "2012 to 2015"),
  fact("r3", "solo", "role", "Freelance consultant"),
  fact("d3", "solo", "date", "2016 to 2020"),
  fact("e4", "undated", "employer", "Globex"),
]);

const draft = (...experience: string[]) => ({
  sections: [
    { kind: "summary", blocks: [{ text: "Analyst at Societe Generique once." }] },
    { kind: "experience", blocks: experience.map((text) => ({ text })) },
  ],
});

describe("missingRoleFindings", () => {
  it("passes when every dated role is named, accents and legal suffixes aside", () => {
    expect(
      missingRoleFindings(
        frame,
        draft(
          "Lead engineer, Northwind Traders | Mar 2021 – present",
          "Freelance consultant | 2016 – 2020",
          "Analyst, Societe Generique | 2012 – 2015",
        ),
      ),
    ).toEqual([]);
  });

  it("raises one blocking finding per dated role Experience leaves out", () => {
    const findings = missingRoleFindings(
      frame,
      draft("Lead engineer, Northwind Traders | Mar 2021 – present"),
    );
    expect(findings.map(({ code, severity }) => [code, severity])).toEqual([
      [missingRoleCode, "error"],
      [missingRoleCode, "error"],
    ]);
    expect(findings[0]?.message).toContain("Freelance consultant (2016 to 2020)");
    expect(findings[1]?.message).toContain("Analyst, Société Générique (2012 to 2015)");
  });

  it("skips an employer the candidate's instructions name, and drafts without Experience", () => {
    expect(
      missingRoleFindings(
        frame,
        draft("Lead engineer, Northwind Traders", "Freelance consultant"),
        "Leave out Société Générique.",
      ),
    ).toEqual([]);
    expect(missingRoleFindings(frame, { sections: [{ kind: "summary", blocks: [] }] })).toEqual([]);
  });
});

describe("runRoleFrameLoader", () => {
  it("is absent without a pinned profile and undefined when the read fails", async () => {
    expect(runRoleFrameLoader({}, "w1", {})).toBeUndefined();
    const load = runRoleFrameLoader({}, "w1", {
      candidateProfileReference: { profileId: "p1", version: 1, checksum: "c" } as never,
    });
    expect(await load?.()).toBeUndefined();
  });
});
