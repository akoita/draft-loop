import { describe, expect, it } from "vitest";

import { canonicalCandidateProfileVersionStaleErrorMessage } from "./candidate-profile-persistence.js";
import {
  type CareerCertificationsDependencies,
  createCareerCertifications,
} from "./career-certifications.js";

const root = "/workspace";
const cited = { storeId: "s", knowledgeBaseId: "kb", sourceId: "cv", versionId: "v1" };
const held = (value: string, extra: object = {}) => ({
  id: `fact-${value.length}`,
  category: "certification",
  field: "certification",
  value,
  provenance: [{ ...cited, kind: "candidate-provided", quote: value }],
  ...extra,
});
const csv = (...rows: string[]) =>
  new TextEncoder().encode(
    ["Name,Url,Authority,Started On,Finished On,License Number", ...rows].join("\n"),
  );
const engineer = "Harbour Data Engineer,https://badges.example/1,Example Cloud,Jul 2025,Jul 2027,";

function world(facts: object[] = [held("Sailor", { category: "role" })], profileHeld = true) {
  const docs = new Map<string, string>();
  let profile = {
    id: "p",
    version: 1,
    status: "reviewed",
    issues: [] as { factIds: string[] }[],
    facts: facts as { id: string; value: string; subjectId?: string; field: string }[],
  };
  const state = { heldBack: false, stale: 0, today: "2026-05-02" };
  const published: string[] = [];
  const service = createCareerCertifications({
    settings: {
      read: async (_root: string, key: string) => docs.get(key),
      write: async (_root: string, key: string, content: string) => void docs.set(key, content),
      remove: async (_root: string, key: string) => docs.delete(key),
    },
    profile: () => ({
      latest: async () => (profileHeld ? { profile } : undefined),
      save: async (input: { expectedVersion: number; patch: object; reviewed: boolean }) => {
        if (state.stale > 0) {
          state.stale -= 1;
          profile = { ...profile, version: profile.version + 1 };
          throw new Error(canonicalCandidateProfileVersionStaleErrorMessage);
        }
        expect(input).toMatchObject({ expectedVersion: profile.version, reviewed: true });
        profile = { ...profile, ...input.patch, version: profile.version + 1 };
        return { profile };
      },
    }),
    publish: async (_base: string, { markdown }: { markdown: string }) => {
      if (state.heldBack) return undefined;
      published.push(markdown);
      return { ...cited, sourceId: "certifications" };
    },
    now: () => new Date(`${state.today}T10:00:00Z`),
  } as unknown as CareerCertificationsDependencies);
  return {
    service,
    state,
    published,
    profile: () => profile,
    values: () => profile.facts.map(({ value }) => value),
    only: async () => (await service.list(root))[0],
  };
}

describe("career certifications (#4229)", () => {
  it("adds a new certification with its source, takes it out and puts it back", async () => {
    const { service, published, values, profile, only } = world();
    expect(await service.importFile(root, csv(engineer, ",,Nobody,,,"))).toEqual({
      added: 1,
      completed: 0,
      unchanged: 0,
      skipped: 1,
    });
    const value = "Harbour Data Engineer, Example Cloud (issued July 2025, valid until July 2027)";
    expect(values()).toEqual(["Sailor", value]);
    expect(published[0]).toContain(`- ${value}. A certification. Link: <https://badges.example/1>`);
    const [quoted] = (profile().facts[1] as unknown as { provenance: { quote: string }[] })
      .provenance;
    expect(published[0]).toContain(quoted?.quote);
    const entry = await only();
    expect(entry).toMatchObject({ held: "added", inProfile: true, expired: false });

    await service.include(root, entry?.id ?? "", false);
    expect(values()).toEqual(["Sailor"]);
    expect(await only()).toMatchObject({ inProfile: false });
    // Importing it again leaves it out.
    expect(await service.importFile(root, csv(engineer))).toMatchObject({ added: 0, unchanged: 1 });
    expect(values()).toEqual(["Sailor"]);
    await service.include(root, entry?.id ?? "", true);
    expect(values()).toEqual(["Sailor", value]);
  });

  it("adds what the person typed or checked, also one they had taken out", async () => {
    const { service, published, values, only } = world();
    const typed = {
      kind: "course" as const,
      name: "  Reading <the> Tides ",
      issuer: "Example Campus",
      issuedOn: "2024",
      url: "https://campus.example/verify/1",
    };
    const nameless = { kind: "course" as const, name: " " };
    expect(await service.addGiven(root, [typed, nameless])).toEqual({
      added: 1,
      completed: 0,
      unchanged: 0,
      skipped: 1,
    });
    const value = "Reading the Tides, Example Campus (issued 2024)";
    expect(values()).toEqual(["Sailor", value]);
    expect(published[0]).toContain("Entered or checked by the candidate, on 2026-05-02.");
    expect(published[0]).toContain(`- ${value}. A course. Link: <https://campus.example/verify/1>`);
    const entry = await only();
    expect(entry).toMatchObject({ origin: "person", kind: "course" });
    await service.include(root, entry?.id ?? "", false);
    expect(await service.addGiven(root, [typed])).toMatchObject({ added: 1 });
    expect(values()).toEqual(["Sailor", value]);
    expect(await service.addGiven(root, [typed])).toMatchObject({ added: 0, unchanged: 1 });
  });

  it("completes a certification the profile names, and undoes only that", async () => {
    const own = held("Example Cloud Certified Harbour Data Engineer");
    const { service, values, profile, only } = world([own]);
    expect(await service.importFile(root, csv(engineer))).toMatchObject({ added: 0, completed: 1 });
    expect(values()).toEqual([own.value, "issued July 2025", "valid until July 2027"]);
    expect(new Set(profile().facts.map(({ subjectId }) => subjectId)).size).toBe(1);
    const entry = await only();
    expect(entry).toMatchObject({ held: "completed", profileText: own.value });
    await service.include(root, entry?.id ?? "", false);
    expect(values()).toEqual([own.value]);
  });

  it("adds nothing for one listed with others or dated otherwise", async () => {
    const group = held("Certifications: Harbour Data Engineer (Jul 2025); Tide Architect (2019)");
    const listed = world([group]);
    expect(await listed.service.importFile(root, csv(engineer))).toMatchObject({ unchanged: 1 });
    expect(listed.values()).toEqual([group.value]);
    expect(await listed.only()).toMatchObject({ held: "listed", inProfile: true });

    // Once that line has left the profile, importing the file again adds it.
    listed.profile().facts.splice(0, 1, { ...held("Sailor"), category: "role" } as never);
    expect(await listed.only()).toMatchObject({ inProfile: false });
    expect(await listed.service.importFile(root, csv(engineer))).toMatchObject({ added: 1 });
    expect(listed.values()).toHaveLength(2);

    const other = world([held("Harbour Data Engineer (2021)")]);
    await other.service.importFile(root, csv(engineer));
    expect(other.values()).toHaveLength(1);
    expect(await other.only()).toMatchObject({ held: "listed", disagrees: true });
  });

  it("does not take a similar certification for the same one", async () => {
    const { service, values } = world([held("Harbour Data Engineer Associate")]);
    await service.importFile(root, csv(engineer));
    expect(values()).toHaveLength(2);
  });

  it("follows a renewal and says when one has expired", async () => {
    const { service, state, values, only } = world();
    await service.importFile(root, csv(engineer));
    state.today = "2027-07-31";
    expect(await only()).toMatchObject({ expired: false });
    state.today = "2027-08-01";
    expect(await only()).toMatchObject({ expired: true });
    await service.importFile(root, csv(engineer.replace("Jul 2025,Jul 2027", "Aug 2027,Aug 2029")));
    expect(values()).toEqual([
      "Sailor",
      "Harbour Data Engineer, Example Cloud (issued August 2027, valid until August 2029)",
    ]);
    expect(await only()).toMatchObject({ expired: false });
  });

  it("saves again when the profile was edited meanwhile", async () => {
    const { service, state, values } = world();
    state.stale = 1;
    await service.importFile(root, csv(engineer));
    expect(values()).toHaveLength(2);
  });

  it("refuses without a profile, for text held back and for another file", async () => {
    await expect(world([], false).service.importFile(root, csv(engineer))).rejects.toMatchObject({
      code: "no_profile",
    });
    const { service, state, values } = world();
    state.heldBack = true;
    await expect(service.importFile(root, csv(engineer))).rejects.toMatchObject({
      code: "source_held_back",
    });
    expect(await service.list(root)).toEqual([]);
    expect(values()).toEqual(["Sailor"]);
    await expect(
      service.importFile(root, new TextEncoder().encode("%PDF-1.7")),
    ).rejects.toMatchObject({ code: "file_pdf" });
    await expect(
      service.include(root, "certification-0000000000000000", true),
    ).rejects.toMatchObject({ code: "certification_not_found" });
  });
});
