import type { JsonObject } from "@draft-loop/providers";
import { describe, expect, it } from "vitest";

import { parseCritique } from "./critic-critique-contract.js";
import { emphasisThemeBuriedCode } from "./critic-emphasis.js";
import {
  capBlockingOmissions,
  isOmissionFindingCode,
  maximumBlockingOmissionFindings,
  omittedAccomplishmentCode,
} from "./critic-omission.js";

/** More omissions than may block. */
const maximumOmissionFindings = maximumBlockingOmissionFindings + 2;

function omissionFinding(overrides: Record<string, unknown>): JsonObject {
  return {
    id: "f1",
    code: omittedAccomplishmentCode,
    category: "coverage",
    severity: "error",
    message:
      '"cut settlement latency by 40%" (chunk-12, payments platform role) proves theme 1; add it as a bullet of that role and shorten its context paragraph.',
    ...overrides,
  } as JsonObject;
}

describe("omission finding severity", () => {
  it("keeps the first blocking omissions and demotes the rest to warnings", () => {
    const findings = Array.from({ length: maximumOmissionFindings }, (_, index) => ({
      code: omittedAccomplishmentCode,
      severity: "error",
      id: `f${index}`,
    }));

    expect(capBlockingOmissions(findings).map(({ severity }) => severity)).toEqual([
      ...Array.from({ length: maximumBlockingOmissionFindings }, () => "error"),
      ...Array.from(
        { length: maximumOmissionFindings - maximumBlockingOmissionFindings },
        () => "warning",
      ),
    ]);
  });

  it("counts only omission errors against the cap and leaves other findings alone", () => {
    const other = { code: emphasisThemeBuriedCode, severity: "error" };
    const warning = { code: omittedAccomplishmentCode, severity: "warning" };
    const findings = [
      other,
      warning,
      ...Array.from({ length: maximumBlockingOmissionFindings + 1 }, (_, index) => ({
        code: omittedAccomplishmentCode,
        severity: "error",
        id: `f${index}`,
      })),
    ];

    const capped = capBlockingOmissions(findings);

    expect(capped[0]).toBe(other);
    expect(capped[1]).toBe(warning);
    expect(capped.slice(2).map(({ severity }) => severity)).toEqual([
      ...Array.from({ length: maximumBlockingOmissionFindings }, () => "error"),
      "warning",
    ]);
    expect(isOmissionFindingCode(omittedAccomplishmentCode)).toBe(true);
    expect(isOmissionFindingCode("editorial-missing-evidence")).toBe(false);
  });
});

describe("omission findings from the critic", () => {
  it("keeps a blocking omission so the round revises instead of ending ready", () => {
    const critique = parseCritique({ findings: [omissionFinding({})] });

    expect(critique.findings).toHaveLength(1);
    expect(critique.findings[0]).toMatchObject({
      code: omittedAccomplishmentCode,
      category: "coverage",
      severity: "error",
    });
  });

  it("lets at most the cap block in one critique", () => {
    const critique = parseCritique({
      findings: Array.from({ length: maximumOmissionFindings }, (_, index) =>
        omissionFinding({ id: `f${index}` }),
      ),
    });

    expect(critique.findings.filter(({ severity }) => severity === "error")).toHaveLength(
      maximumBlockingOmissionFindings,
    );
    expect(critique.findings.filter(({ severity }) => severity === "warning")).toHaveLength(
      maximumOmissionFindings - maximumBlockingOmissionFindings,
    );
  });
});
