import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkJournalStoredNote } from "@draft-loop/schemas/work-journal";
import type { BlobStoragePort } from "@draft-loop/storage";
import { afterEach, describe, expect, it } from "vitest";

import { canonicalCandidateProfileDerivationApprovalErrorMessage } from "./candidate-profile-derivation.js";
import { writeCareerRepositories } from "./career-repositories.js";
import {
  createTestKnowledge,
  openTestHistory,
  openTestKnowledgeStore,
} from "./embedded-test-support.js";
import { createHostedApplicationDriver } from "./hosted-driver.js";
import { createApplicationService } from "./index.js";
import { repositoryProfilePorts } from "./repository-fact-ports.js";
import {
  currentCareerProfile,
  type RepositoryReadDependencies,
  readRepositoryIntoProfile,
  removeRepositoryFacts,
} from "./repository-fact-reading.js";
import { createWorkJournalProfile } from "./work-journal-profile.js";
import { renderWorkJournalMarkdown } from "./work-journal-source.js";
import type { WorkspaceSettingName, WorkspaceSettingsPort } from "./workspace-settings.js";

const silent = { write: () => undefined };
const workspace = "/tenants/tenant-a/workspaces/workspace-1";
const storeReference = "/tenants/tenant-a/knowledge-stores/hosted-store";
const scratch: string[] = [];

afterEach(async () => {
  await Promise.all(scratch.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

function memorySettings(): WorkspaceSettingsPort {
  const documents = new Map<string, string>();
  const key = (reference: string, name: WorkspaceSettingName) => `${reference}#${name}`;
  return {
    read: async (reference, name) => documents.get(key(reference, name)),
    write: async (reference, name, content) => {
      documents.set(key(reference, name), content);
    },
    remove: async (reference, name) => documents.delete(key(reference, name)),
  };
}

const noExports: BlobStoragePort = {
  put: async () => {
    throw new Error("no exports in this test");
  },
  get: async () => undefined,
  exists: async () => false,
  delete: async () => false,
};

/** A hosted fixture workspace whose selection names one synthetic career source. */
async function hostedWorkspace() {
  const directory = await mkdtemp(join(tmpdir(), "draft-loop-hosted-profile-"));
  scratch.push(directory);
  const storeRoot = join(directory, "store");
  const sourcePath = join(directory, "career.md");
  await writeFile(
    sourcePath,
    "# Experience\n\n## Platform Engineer, Example Ledger (2020-2024)\n\n- Built TypeScript services with deterministic testing.\n",
  );
  const ids = ["hosted-store", "hosted-ckb", "hosted-source", "hosted-version"].concat([
    "said",
    "said-version",
    "left-behind",
    "left-behind-version",
  ]);
  const knowledge = createTestKnowledge({
    generateId: () => ids.shift() ?? "unexpected-id",
    now: () => "2026-10-25T10:00:00.000Z",
  });
  await knowledge.initializeStore({ storeRoot });
  await knowledge.importKnowledgeSourceFile({
    storeRoot,
    knowledgeBaseId: "hosted-ckb",
    sourcePath,
  });
  const history = join(directory, "history.db");
  const service = createApplicationService(
    createHostedApplicationDriver({
      settings: memorySettings(),
      storage: { open: async () => openTestHistory(history), exportBlobs: noExports },
      openKnowledgeStore: async (reference) => {
        if (reference !== storeReference) throw new Error("unknown store");
        return await openTestKnowledgeStore(storeRoot);
      },
    }),
  );
  await service.initialize(
    { root: workspace, jobDescription: "job.md", sources: "sources", fixtureMode: true },
    silent,
  );
  await service.configureKnowledgeSelection(
    {
      root: workspace,
      entries: [
        { storeRoot: storeReference, storeId: "hosted-store", knowledgeBaseId: "hosted-ckb" },
      ],
    },
    silent,
  );
  /** Saves one more career source in the store, as an accepted suggestion or an upload does. */
  const addSource = async (name: string, text: string) => {
    const path = join(directory, name);
    await writeFile(path, text);
    const [sourceId, versionId] = ids;
    await knowledge.importKnowledgeSourceFile({
      storeRoot,
      knowledgeBaseId: "hosted-ckb",
      sourcePath: path,
    });
    if (sourceId === undefined || versionId === undefined) throw new Error("no ids left");
    return { storeId: "hosted-store", knowledgeBaseId: "hosted-ckb", sourceId, versionId };
  };
  return { service, addSource };
}

describe("hosted career profile derivation", () => {
  it("derives a fixture workspace's profile from its hosted store and saves a version", async () => {
    const { service } = await hostedWorkspace();

    const derived = await service.deriveCanonicalCandidateProfile({
      root: workspace,
      profileId: "career",
      allowProviderData: true,
    });

    expect(derived.profile).toMatchObject({ id: "career", version: 1, status: "draft" });
    expect(
      await service.getCanonicalCandidateProfile({ root: workspace, profileId: "career" }),
    ).toMatchObject({ profile: { version: 1 } });
  });

  it("saves nothing when the derivation was cancelled before it began", async () => {
    const { service } = await hostedWorkspace();
    const controller = new AbortController();
    controller.abort();

    await expect(
      service.deriveCanonicalCandidateProfile({
        root: workspace,
        profileId: "career",
        allowProviderData: true,
        signal: controller.signal,
      }),
    ).rejects.toThrow();
    expect(
      await service.listCanonicalCandidateProfileVersions({ root: workspace, profileId: "career" }),
    ).toEqual([]);
  });

  it("refuses without the person's approval, as the desktop does", async () => {
    const { service } = await hostedWorkspace();

    await expect(
      service.deriveCanonicalCandidateProfile({
        root: workspace,
        profileId: "career",
        allowProviderData: false,
      }),
    ).rejects.toThrow(canonicalCandidateProfileDerivationApprovalErrorMessage);
  });
});

describe("saving accepted profile changes", () => {
  const profileId = "career";

  /** A reviewed fixture profile, and the patch that adds one project name citing a source. */
  async function reviewedProfile() {
    const { service, addSource } = await hostedWorkspace();
    const derived = await service.deriveCanonicalCandidateProfile({
      root: workspace,
      profileId,
      allowProviderData: true,
    });
    const issues = derived.profile.issues.map((issue) => ({
      ...issue,
      status: "acknowledged" as const,
    }));
    await service.editCanonicalCandidateProfile({
      root: workspace,
      profileId,
      expectedVersion: 1,
      patch: { issues },
    });
    const reviewed = await service.reviewCanonicalCandidateProfile({
      root: workspace,
      profileId,
      expectedVersion: 2,
    });
    const save = (cited: Awaited<ReturnType<typeof addSource>>, statements = [cited]) => {
      const name = {
        id: "fact-suggested-1",
        category: "project",
        subjectId: "project-ledger",
        field: "name",
        value: "Example Ledger",
        provenance: [{ ...cited, kind: "candidate-provided", quote: "It is Example Ledger." }],
      } as unknown as (typeof reviewed.profile.facts)[number];
      return service.saveAcceptedProfileChanges?.({
        root: workspace,
        profileId,
        expectedVersion: reviewed.profile.version,
        patch: { facts: [...reviewed.profile.facts, name] },
        statements,
        reviewed: true,
      });
    };
    return { service, addSource, save, version: reviewed.profile.version };
  }
  const said = "# Candidate statement\n\n> It is Example Ledger.\n";

  it("takes the statement into the evidence and stays reviewed and up to date (#4060)", async () => {
    const { service, addSource, save, version } = await reviewedProfile();
    const statement = await addSource("said.md", said);

    const saved = await save(statement);

    expect(saved?.profile).toMatchObject({ status: "reviewed", version: version + 2 });
    expect(saved?.profile.facts.map(({ value }) => value)).toContain("Example Ledger");
    expect(
      await service.getCandidateProfileFreshness?.({ root: workspace, profileId }),
    ).toMatchObject({ state: "up-to-date" });
  });

  it("takes in a statement a failed attempt left behind", async () => {
    const { service, addSource, save } = await reviewedProfile();
    const leftBehind = await addSource("left-behind.md", `${said}\nAn earlier attempt.\n`);
    const statement = await addSource("said.md", said);

    await save(statement, [statement, leftBehind]);

    expect(
      await service.getCandidateProfileFreshness?.({ root: workspace, profileId }),
    ).toMatchObject({ state: "up-to-date" });
  });

  it("saves the change and keeps showing a new document that waits to be read", async () => {
    const { service, addSource, save } = await reviewedProfile();
    await addSource("new-cv.md", "# Experience\n\n- Ran a harbour office.\n");
    const statement = await addSource("said.md", said);

    expect((await save(statement))?.profile.status).toBe("reviewed");
    expect(
      await service.getCandidateProfileFreshness?.({ root: workspace, profileId }),
    ).toMatchObject({ state: "update-available", newSourceCount: 1 });
  });

  it("still refuses a fact that cites a source outside the evidence", async () => {
    const { addSource, save } = await reviewedProfile();
    const statement = await addSource("said.md", said);

    await expect(save({ ...statement, sourceId: "elsewhere" })).rejects.toMatchObject({
      name: "SemanticValidationError",
    });
  });

  it("takes an approved work note's facts in at once, and stays reviewed (#4340)", async () => {
    const { service, addSource, version } = await reviewedProfile();
    const note = {
      id: "wjn_fixture_0001",
      content: {
        title: "Offline mode for the reader",
        summary: "Designed offline reading with a local queue, to keep readers working on trains.",
        period: { start: "2026-10" },
        project: { name: "Fernhill Reader", visibility: "public" },
        technologies: ["SQLite"],
        category: "feature",
        candidate_role: ["designed"],
        links: [],
        metrics: [],
      },
    } as unknown as WorkJournalStoredNote;
    const source = await addSource("note.md", renderWorkJournalMarkdown(note));
    const journal = createWorkJournalProfile({
      settings: memorySettings(),
      profile: (root) => repositoryProfilePorts({ service, root }),
    });

    await expect(journal.add(workspace, { note, tier: "normal", source })).resolves.toMatchObject({
      status: "added",
      added: 3,
    });

    const latest = currentCareerProfile(
      await service.listCanonicalCandidateProfileVersions({ root: workspace, profileId }),
    );
    expect(latest?.profile).toMatchObject({ status: "reviewed", version: version + 2 });
    expect(latest?.profile.facts.map(({ value }) => value)).toContain("Fernhill Reader");
    expect(
      await service.getCandidateProfileFreshness?.({ root: workspace, profileId }),
    ).toMatchObject({ state: "up-to-date" });
  });

  it("takes a repository read's facts in and out again, and stays reviewed (#4201)", async () => {
    const { service, addSource } = await reviewedProfile();
    const settings = memorySettings();
    const name = "ada-example/tidemark";
    const url = `https://github.com/${name}`;
    await writeCareerRepositories(settings, workspace, {
      schemaVersion: 1,
      enabled: true,
      logins: ["ada-example"],
      repositories: [{ name, origin: "evidence", yours: true, enabled: true }],
    });
    const said = "Serves offline tide tables";
    const dependencies: RepositoryReadDependencies = {
      settings,
      profile: repositoryProfilePorts({ service, root: workspace }),
      reader: {
        head: async () => ({ commit: "c1" }),
        read: async () => ({ repository: { name, url, commit: "c1" }, documents: [], leftOut: 0 }),
      } as never,
      publish: async (_base, { markdown }) => addSource("repository.md", markdown),
      extract: async () => ({
        projectName: "Tidemark",
        refused: {},
        costUsd: 0,
        facts: [
          {
            about: "project",
            kind: "feature",
            statement: said,
            status: "alpha",
            quote: said,
            source: { label: "README.md", url },
          },
        ],
      }),
      failedCostUsd: () => 0,
      onError: (error) => {
        throw error;
      },
    };
    const newest = async () => {
      const versions = await service.listCanonicalCandidateProfileVersions({ root: workspace });
      const record = currentCareerProfile(versions);
      if (record === undefined) throw new Error("no profile");
      return record.profile;
    };
    const before = await newest();
    expect(await readRepositoryIntoProfile(dependencies, workspace, name)).toMatchObject({
      outcome: "added",
      added: 2,
    });
    const after = await newest();
    expect(after).toMatchObject({ version: before.version + 2, status: "reviewed" });
    expect(after.facts.map(({ value }) => value).sort()).toEqual(
      [
        ...before.facts.map(({ value }) => value),
        "Tidemark",
        "Serves offline tide tables (alpha)",
      ].sort(),
    );
    expect(await removeRepositoryFacts(dependencies, workspace, name)).toBe(2);
    const undone = await newest();
    expect(undone.status).toBe("reviewed");
    expect(undone.facts).toEqual(before.facts);
  });
});
