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

  it("joins the job's employer and title, or keeps the one it has", () => {
    expect(nameFromBrief(read(" Platform  engineer ", "Acme"))).toBe("Acme - Platform engineer");
    expect(nameFromBrief(read("CDI - Platform engineer - Lyon", "Acme"), "Lyon, France")).toBe(
      "Acme - Platform engineer",
    );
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
    expect(onRename).toHaveBeenCalledWith("Acme - Platform engineer");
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

  it("renames a pasted ad's first line, and keeps any other name", async () => {
    const getOpportunity = async () => read("Platform engineer", "Acme");
    const readJob = async () => ({
      origin: "pasted-text" as const,
      text: "\nWe are hiring!\nAcme needs a platform engineer.",
    });
    const onRename = vi.fn(async () => undefined);
    await renameFromBrief(
      { getOpportunity },
      brief,
      () => ({ name: "Hiring list", onRename }),
      readJob,
    );
    expect(onRename).not.toHaveBeenCalled();
    await renameFromBrief(
      { getOpportunity },
      brief,
      () => ({ name: "We are hiring!", onRename }),
      readJob,
    );
    expect(onRename).toHaveBeenCalledWith("Acme - Platform engineer");
  });

  it("keeps a name typed while the job was read", async () => {
    const onRename = vi.fn(async () => undefined);
    let name = "Job at example.com";
    await renameFromBrief(
      {
        getOpportunity: async () => {
          name = "My dream job";
          return read("Platform engineer", "Acme");
        },
      },
      brief,
      () => ({ name, onRename }),
    );
    expect(onRename).not.toHaveBeenCalled();
  });

  it("leaves the job's own place out of a job page's title", async () => {
    const onRename = vi.fn(async () => undefined);
    await renameFromBrief(
      { getOpportunity: async () => read("CDI - Platform engineer - Lyon", "Acme") },
      brief,
      () => ({ name: "Job at example.com", onRename }),
      async () => ({ origin: "url", text: "# Platform engineer\nLocation: Lyon, France\nMission" }),
    );
    expect(onRename).toHaveBeenCalledWith("Acme - Platform engineer");
  });

  it("still renames a site name when the job cannot be read", async () => {
    const onRename = vi.fn(async () => undefined);
    await renameFromBrief(
      { getOpportunity: async () => read("Platform engineer", "Acme") },
      brief,
      () => ({ name: "Job at example.com", onRename }),
      () => Promise.reject(new Error("offline")),
    );
    expect(onRename).toHaveBeenCalledWith("Acme - Platform engineer");
  });
});
