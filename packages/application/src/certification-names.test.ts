import { describe, expect, it } from "vitest";

import {
  certificationKey,
  isNameOf,
  namedAmong,
  sameCertification,
} from "./certification-names.js";

describe("certification names", () => {
  it("knows one certification under the names a badge, a list and a CV give it", () => {
    const fabric = {
      name: "CHTA: Certified Harbour Tide Administrator",
      issuer: "The Example Foundation",
    };
    expect(isNameOf("Example Foundation Certified Harbour Tide Administrator, 2019", fabric)).toBe(
      true,
    );
    const course = {
      name: "EXW211: Tide.js Application Development",
      issuer: "Example Foundation",
    };
    expect(isNameOf("Tide.js Application Development (2020)", course)).toBe(true);
    const kit = {
      name: "Build tide agents with Harbour Development Kit (HDK)",
      issuer: "Example Skills",
    };
    expect(isNameOf("Build Tide Agents with HDK, October 2025", kit)).toBe(true);
    expect(
      sameCertification(
        { name: "Harbour Engineer Certification", issuer: "Example" },
        { name: "Example Cloud Certified Harbour Engineer", issuer: "Example Cloud" },
      ),
    ).toBe(true);
  });

  it("keeps two apart when only their issuers or codes differ", () => {
    const tide = { name: "Tide Fundamentals", issuer: "Tide Labs" };
    const reef = { name: "Reef Fundamentals Certification", issuer: "Reef Labs" };
    expect(sameCertification(tide, reef)).toBe(false);
    expect(certificationKey(tide)).not.toBe(certificationKey(reef));
    expect(isNameOf("Fundamentals", tide)).toBe(false);
    expect(
      sameCertification({ name: "Harbour Studies EX101" }, { name: "Harbour Studies EX102" }),
    ).toBe(false);
    expect(
      sameCertification({ name: "Harbour Engineer" }, { name: "Harbour Engineer Associate" }),
    ).toBe(false);
  });

  it("finds one in a line that holds several", () => {
    const line =
      "Example: Harbour Engineer (July 2025). Tide Systems: Deep Reefs, Shallow Reefs; Build Tide Agents with HDK and Deploy Many Tide Agents with HDK (2025); the Original Harbour Lead and the Original Harbour Pilot tracks";
    const named = (name: string) => namedAmong(line, { name, issuer: "Example" });
    for (const name of [
      "Harbour Engineer Certification",
      "Tide Systems: Shallow Reefs",
      "Deploy Many Tide Agents with Harbour Development Kit (HDK) and Harbour Engine",
      "THE ORIGINAL - HARBOUR LEAD",
      "THE ORIGINAL - HARBOUR PILOT",
    ]) {
      expect(named(name), name).toBe(true);
    }
    for (const name of [
      "Harbour Engineer Associate",
      "Coral Systems: Shallow Reefs",
      "Tide Systems: Black Reefs",
      "Certified Tide Developer - Example",
    ]) {
      expect(named(name), name).toBe(false);
    }
  });
});
