import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import type { OpportunityRecordResult } from "./bridge.js";
import { isSiteName, nameFromBrief, renameFromBrief } from "./simple-path-name.js";

const text = (value: string) => ({ value, sourceIds: [] });
const read = (role: string | null, employer: string | null) =>
  ({
    role: role === null ? null : text(role),
    employer: employer === null ? null : text(employer),
  }) as unknown as OpportunityRecordResult;
const brief = { briefId: "brief-1", version: 2 };

describe("naming an application once its job ad is read", () => {
  it("knows the site names Redakloop gives, in both screen languages", () => {
    expect(isSiteName("Job at linkedin.com")).toBe(true);
    expect(isSiteName("Offre sur jobs.example.co.uk")).toBe(true);
    expect(isSiteName("Job at Acme")).toBe(false);
    expect(isSiteName("Platform engineer at acme.com")).toBe(false);
    const french = readFileSync(
      new URL("../../client-core/src/locales/fr/messages.po", import.meta.url),
      "utf8",
    );
    expect(french).toContain('msgid "Job at {host}"\nmsgstr "Offre sur {host}"');
  });

  it("joins the job's title and employer, or keeps the one it has", () => {
    expect(nameFromBrief(read(" Platform  engineer ", "Acme"))).toBe("Platform engineer at Acme");
    expect(nameFromBrief(read("Platform engineer", null))).toBe("Platform engineer");
    expect(nameFromBrief(read(null, "Acme"))).toBe("Acme");
    expect(nameFromBrief(read(null, null))).toBeUndefined();
    expect(nameFromBrief(read("r".repeat(100), "e".repeat(100)))?.length).toBe(120);
  });

  it("renames a site name from the brief version it was given", async () => {
    const getOpportunity = vi.fn(async () => read("Platform engineer", "Acme"));
    const onRename = vi.fn(async () => undefined);
    await renameFromBrief({ getOpportunity }, brief, () => ({
      name: "Job at example.com",
      onRename,
    }));
    expect(getOpportunity).toHaveBeenCalledWith("brief-1", 2);
    expect(onRename).toHaveBeenCalledWith("Platform engineer at Acme");
  });

  it("keeps a name typed while the ad loaded, and the site name when nothing was read", async () => {
    const onRename = vi.fn(async () => undefined);
    await renameFromBrief({ getOpportunity: async () => read("Engineer", "Acme") }, brief, () => ({
      name: "My dream job",
      onRename,
    }));
    await renameFromBrief({ getOpportunity: async () => read(null, null) }, brief, () => ({
      name: "Job at example.com",
      onRename,
    }));
    await renameFromBrief(
      { getOpportunity: () => Promise.reject(new Error("offline")) },
      brief,
      () => ({ name: "Job at example.com", onRename }),
    );
    expect(onRename).not.toHaveBeenCalled();
  });
});
