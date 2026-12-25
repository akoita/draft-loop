import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import type { OmissionCheckOmission } from "./critic-omission-check.js";
import { omissionsTheCvLacks } from "./critic-omission-stated.js";

function draft(kind: string, ...lines: readonly string[]): Pick<DraftArtifact, "sections"> {
  return {
    sections: [
      {
        id: "section",
        kind,
        blocks: lines.map((text, index) => ({
          id: `block-${index}`,
          type: /\b20\d\d\b/u.test(text) ? "paragraph" : "bullet",
          text,
        })),
      },
    ],
  } as unknown as Pick<DraftArtifact, "sections">;
}

function omission(accomplishment: string, role = "Runtime project"): OmissionCheckOmission {
  return {
    chunkId: "chunk",
    themeId: "theme-1",
    accomplishment,
    role,
    status: "left-out",
    move: "Add it.",
  };
}

const tracking = omission(
  "Run persistence, trace IDs, structured logs, and token and cost tracking.",
);
const line =
  "Provided a hosted service with structured logs, trace IDs and token and cost tracking.";

describe("omissionsTheCvLacks", () => {
  it("takes out an accomplishment one line already states in another order", () => {
    expect(omissionsTheCvLacks([tracking], draft("projects", line))).toEqual([]);
  });

  it.each([
    [
      "words spread over several lines",
      draft("projects", "Structured logs, trace IDs.", "Token and cost tracking, run persistence."),
    ],
    ["a keyword list", draft("skills", line)],
    [
      "a line that denies it",
      draft("projects", "Did not add structured logs, trace IDs or token and cost tracking."),
    ],
  ])("keeps it against %s", (_name, artifact) => {
    expect(omissionsTheCvLacks([tracking], artifact)).toEqual([tracking]);
  });

  it("keeps one whose number the line leaves out", () => {
    const measured = omission("Evaluation reports 40 curated attack cases blocked by the proxy.");
    const artifact = draft(
      "projects",
      "Ran the evaluation, reports curated attack cases blocked by the proxy.",
    );
    expect(omissionsTheCvLacks([measured], artifact)).toEqual([measured]);
  });

  it("keeps one that only another role's line states", () => {
    const atBank = omission(
      "Designed nightly batch monitoring alerts dashboards",
      "Northwind Bank",
    );
    const atShop = omission(
      "Rewrote payment retries across regional storefront services",
      "Acme Shop",
    );
    const artifact = draft(
      "experience",
      "Acme Shop | Engineer | 2020 to 2022",
      "Designed nightly batch monitoring alerts and dashboards.",
    );
    expect(omissionsTheCvLacks([atBank, atShop], artifact)).toEqual([atBank, atShop]);
  });

  it("keeps a quote too short to compare by its words", () => {
    const short = omission("Built REST services");
    expect(omissionsTheCvLacks([short], draft("projects", "Built REST services."))).toEqual([
      short,
    ]);
  });
});
