import type { WorkJournalStoredNote } from "@draft-loop/schemas/work-journal";
import type { WorkspaceSettingsPort } from "@draft-loop/storage";
import { describe, expect, it, vi } from "vitest";

import { canonicalCandidateProfileVersionStaleErrorMessage } from "./candidate-profile-persistence.js";
import { writeCareerRepositories } from "./career-repositories.js";
import type { RepositoryProfilePorts } from "./repository-fact-reading.js";
import { sensitiveKnowledgeConsentFilename } from "./sensitive-knowledge-consent.js";
import {
  createWorkJournalProfile,
  planWorkJournalFacts,
  workJournalRepository,
} from "./work-journal-profile.js";
import { renderWorkJournalMarkdown } from "./work-journal-source.js";

// Fictional project, repository and links only.
const content: WorkJournalStoredNote["content"] = {
  title: "Offline mode for the *Fernhill* reader",
  summary: "Designed offline reading with a local queue, to keep readers working on trains.",
  period: { start: "2026-10-12", end: "2026-10-30" },
  project: { name: "Fernhill Reader", visibility: "public", repository: "fernhill/reader" },
  technologies: ["TypeScript", "SQLite"],
  category: "feature",
  candidate_role: ["designed", "directed"],
  links: [{ kind: "pull-request", url: "https://github.com/fernhill/reader/pull/42" }],
  metrics: [{ description: "Sync errors fell to 2% of sessions", how_measured: "sync logs" }],
};
const note = { id: "wjn_fixture_0001", status: "pending", content } as WorkJournalStoredNote;
const of = (change: Partial<typeof content>) => ({
  ...note,
  content: { ...content, ...change },
});

const held = (field: string, value: string, subjectId = "project-1") => ({
  category: "project" as const,
  subjectId,
  field,
  value,
  provenance: [],
});
const fields = (plan: ReturnType<typeof planWorkJournalFacts>) =>
  plan.facts.map(({ field, value }) => `${field}: ${value}`);

const contribution =
  "contribution: Offline mode for the *Fernhill* reader (designed, directed): Designed offline reading with a local queue, to keep readers working on trains.";
const result = "result: Sync errors fell to 2% of sessions";

describe("the facts of an approved note", () => {
  it("files a new public project under the subject its repository's reading uses", () => {
    const plan = planWorkJournalFacts({ note, profile: [] });
    expect(plan.subjectId).toMatch(/^project-repository-/u);
    expect(fields(plan)).toEqual([
      "name: Fernhill Reader",
      contribution,
      "technology: TypeScript",
      "technology: SQLite",
      result,
    ]);
  });

  it("quotes the approved source's own words", () => {
    const markdown = renderWorkJournalMarkdown(note);
    for (const { quote } of planWorkJournalFacts({ note, profile: [] }).facts) {
      expect(markdown).toContain(quote);
    }
  });

  it("joins the profile's project and leaves its make-up to a repository that is read", () => {
    const plan = planWorkJournalFacts({
      note,
      profile: [held("name", "Fernhill reader")],
      readRepositories: ["Fernhill/Reader"],
    });
    expect(plan.subjectId).toBe("project-1");
    expect(fields(plan)).toEqual([contribution, result]);
  });

  it("adds everything about work that did not ship, with the claim's limit", () => {
    const plan = planWorkJournalFacts({
      note: of({ outcome: "diagnosed", verified_by: "reproduced under load" }),
      profile: [held("name", "Fernhill Reader")],
      readRepositories: ["fernhill/reader"],
    });
    expect(plan.facts[0]?.value).toContain("(designed, directed; diagnosed, not shipped)");
    expect(plan.facts.map(({ field }) => field)).toContain("technology");
  });

  it("never states a private project's name", () => {
    const plan = planWorkJournalFacts({
      note: of({ project: { name: "Hidden Harbour", visibility: "private" }, links: [] }),
      profile: [],
    });
    expect(plan.facts.map(({ field }) => field)).not.toContain("name");
    expect(JSON.stringify(plan)).not.toContain("Harbour");
  });

  it("leaves out a differing figure and what the project already says", () => {
    const plan = planWorkJournalFacts({
      note,
      profile: [
        held("name", "Fernhill Reader"),
        held("result", "Sync errors fell to 5% of sessions"),
        held("technology", "Uses SQLite, TypeScript"),
      ],
    });
    expect(plan.disagreements).toEqual([
      { found: content.metrics[0]?.description, profile: "Sync errors fell to 5% of sessions" },
    ]);
    expect(fields(plan)).toEqual([contribution]);
  });

  it.each([
    [{ repository: "https://github.com/fernhill/reader.git" }, [], "fernhill/reader"],
    [{ repository: "git@github.com:fernhill/reader.git" }, [], "fernhill/reader"],
    [{}, content.links, "fernhill/reader"],
    [{}, [{ kind: "document", url: "https://notgithub.com/fernhill/reader" }], undefined],
  ])("reads the repository from %o", (project, links, expected) => {
    expect(
      workJournalRepository({
        project: { name: "Fernhill Reader", visibility: "public", ...project },
        links: links as typeof content.links,
      }),
    ).toBe(expected);
  });
});

describe("adding an approved note to the profile", () => {
  const source = {
    storeId: "store-1",
    knowledgeBaseId: "base-1",
    sourceId: "source-1",
    versionId: "version-1",
  };
  function harness(facts: readonly unknown[] | undefined = []) {
    const files = new Map<string, string>();
    const settings = {
      read: async (_root: string, name: string) => files.get(name),
      write: async (_root: string, name: string, text: string) => void files.set(name, text),
    } as unknown as WorkspaceSettingsPort;
    const record = { profile: { id: "career", version: 3, status: "reviewed", facts } };
    const profile = {
      latest: vi.fn(async () => (facts === undefined ? undefined : record)),
      save: vi.fn(async (_input: unknown) => record),
      carryForward: vi.fn(async () => undefined),
    };
    const { add, repositoriesRead } = createWorkJournalProfile({
      settings,
      profile: () => profile as unknown as RepositoryProfilePorts,
    });
    return { add, files, profile, repositoriesRead, settings };
  }

  it("saves one version that stays reviewed and takes the list along", async () => {
    const { add, profile } = harness();
    await expect(add("root", { note, tier: "normal", source })).resolves.toEqual({
      status: "added",
      added: 5,
      disagreements: [],
    });
    expect(profile.save).toHaveBeenCalledWith(
      expect.objectContaining({ expectedVersion: 3, reviewed: true, statements: [source] }),
    );
    expect(profile.carryForward).toHaveBeenCalledOnce();
  });

  it("counts a repository as read only while it is on and was read", async () => {
    const { add, profile, repositoriesRead, settings } = harness();
    const entry = { name: "fernhill/reader", origin: "account", yours: true, enabled: true };
    const save = (readCommit?: string) =>
      writeCareerRepositories(settings, "root", {
        schemaVersion: 1,
        enabled: true,
        logins: [],
        repositories: [{ ...entry, ...(readCommit === undefined ? {} : { readCommit }) }],
      } as never);
    await save();
    expect(await repositoriesRead("root", "Reader")).toEqual([]);
    expect(await add("root", { note, tier: "normal", source })).toMatchObject({ added: 5 });
    await save("abc123");
    for (const project of ["Reader", "fernhill/reader"]) {
      expect(await repositoriesRead("root", project)).toEqual(["fernhill/reader"]);
    }
    expect(await repositoriesRead("root", "Another project")).toEqual([]);
    expect(await add("root", { note, tier: "normal", source })).toMatchObject({ added: 3 });
    expect(profile.save).toHaveBeenCalledTimes(2);
  });

  it("withholds a sensitive note without consent, and a never-share one always", async () => {
    const { add, files, profile } = harness();
    expect(await add("root", { note, tier: "sensitive", source })).toEqual({ status: "withheld" });
    files.set(
      sensitiveKnowledgeConsentFilename,
      JSON.stringify({
        schemaVersion: 1,
        allowSensitive: true,
        updatedAt: "2026-11-03T10:00:00.000Z",
      }),
    );
    expect(await add("root", { note, tier: "never-share", source })).toEqual({
      status: "withheld",
    });
    expect(profile.save).not.toHaveBeenCalled();
    expect(await add("root", { note, tier: "sensitive", source })).toMatchObject({
      status: "added",
    });
  });

  it("plans again once when the profile was edited meanwhile", async () => {
    const { add, profile } = harness();
    const stale = new Error(canonicalCandidateProfileVersionStaleErrorMessage);
    profile.save.mockRejectedValueOnce(stale);
    expect(await add("root", { note, tier: "normal", source })).toMatchObject({ status: "added" });
    profile.save.mockRejectedValue(stale);
    await expect(add("root", { note, tier: "normal", source })).rejects.toBe(stale);
  });

  it("does nothing without a profile, or when the profile says it all", async () => {
    const none = harness();
    none.profile.latest.mockResolvedValue(undefined);
    expect(await none.add("root", { note, tier: "normal", source })).toEqual({
      status: "no-profile",
    });
    const plan = planWorkJournalFacts({ note, profile: [] });
    const full = harness(plan.facts.map(({ field, value }) => held(field, value, plan.subjectId)));
    expect(await full.add("root", { note, tier: "normal", source })).toEqual({
      status: "nothing-new",
      disagreements: [],
    });
  });
});
