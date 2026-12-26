import { describe, expect, it } from "vitest";
import { applicationNameFromJob, roleWithoutContract } from "./application-job-name.js";

const lyon = "Lyon, Auvergne-Rhône-Alpes, France";

describe("the role in a job ad's title", () => {
  it.each([
    ["CDI - Data Engineer - Lyon", "Data Engineer"],
    ["Data Engineer (H/F)", "Data Engineer"],
    ["Data Engineer F/H - CDI Lyon", "Data Engineer"],
    ["Data Engineer - Platform [Permanent - CDI] (f/m/d)", "Data Engineer - Platform"],
    ["Data Engineer | Full-time", "Data Engineer"],
    ["Data Engineer, Payments - Billing", "Data Engineer, Payments - Billing"],
    ["Data Engineer (Core Squad)", "Data Engineer (Core Squad)"],
    ["Data Engineer - Berlin", "Data Engineer - Berlin"],
    ["Full-stack Engineer", "Full-stack Engineer"],
    ["CDI - Lyon", "Lyon"],
    ["CDI", "CDI"],
    ["(H/F)", "(H/F)"],
  ])("reads %s as %s", (title, role) => {
    expect(roleWithoutContract(title, lyon)).toBe(role);
  });

  it("keeps a place when the ad names no location", () => {
    expect(roleWithoutContract("Data Engineer - Lyon")).toBe("Data Engineer - Lyon");
  });
});

describe("an application's name from its job", () => {
  it("puts the employer before the role, or uses whichever one the ad names", () => {
    expect(
      applicationNameFromJob({
        role: " CDI -  Data Engineer - Lyon",
        employer: "Example  Ledger",
        location: lyon,
      }),
    ).toBe("Example Ledger - Data Engineer");
    expect(applicationNameFromJob({ role: "Data Engineer" })).toBe("Data Engineer");
    expect(applicationNameFromJob({ role: " ", employer: "Acme" })).toBe("Acme");
    expect(applicationNameFromJob({ employer: "  " })).toBeUndefined();
  });

  it("stays within the name limit", () => {
    const name = applicationNameFromJob({ role: "r".repeat(100), employer: "e".repeat(100) });
    expect(name?.length).toBe(120);
  });
});
