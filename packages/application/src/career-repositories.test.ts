import { GithubReadError } from "@draft-loop/ingestion/github-repository";
import type { WorkspaceSettingsPort } from "@draft-loop/storage";
import { describe, expect, it } from "vitest";
import { type CareerRepositoryEvidence, createCareerRepositories } from "./career-repositories.js";

const root = "/workspace";
const evidence: CareerRepositoryEvidence = {
  contacts: ["https://github.com/ada-example"],
  texts: [
    "Built https://github.com/ada-example/tidemark and https://github.com/ada-example/forked",
    "Used https://github.com/other-org/library, thanks to https://github.com/grace-example",
  ],
};
const listed = (name: string, fork = false) => ({
  name,
  description: `About ${name}`,
  fork,
  archived: false,
  pushedAt: "2026-05-01T00:00:00Z",
});

function build(found: CareerRepositoryEvidence = evidence, listRepositories?: () => never) {
  const docs = new Map<string, string>();
  const settings: WorkspaceSettingsPort = {
    read: async (_root, name) => docs.get(name),
    write: async (_root, name, content) => void docs.set(name, content),
    remove: async (_root, name) => docs.delete(name),
  };
  const asked: string[] = [];
  const service = createCareerRepositories({
    settings,
    evidence: async () => found,
    reader: {
      listRepositories: async (login) => {
        asked.push(login);
        listRepositories?.();
        return [
          listed("ada-example/Tidemark"),
          listed("ada-example/forked", true),
          listed("ada-example/notes"),
          listed("ada-example/unnamed-fork", true),
        ];
      },
    },
    now: () => new Date("2026-05-02T00:00:00Z"),
  });
  return { service, asked, docs };
}
const states = (settings: { repositories: readonly { name: string; enabled: boolean }[] }) =>
  Object.fromEntries(settings.repositories.map(({ name, enabled }) => [name, enabled]));

describe("the repositories Redakloop may read (#4200)", () => {
  it("shows what the evidence names without asking GitHub or saving", async () => {
    const { service, asked, docs } = build();
    const view = await service.view(root);
    expect(view.enabled).toBe(false);
    expect(view.logins).toEqual(["ada-example"]);
    expect(states(view)).toEqual({
      "ada-example/tidemark": true,
      "ada-example/forked": true,
      "other-org/library": false,
    });
    expect(asked).toEqual([]);
    expect(docs.size).toBe(0);
  });

  it("lists the account, keeps forks and unnamed repositories off and keeps the person's choice", async () => {
    const { service, asked } = build();
    await service.change(root, {
      kind: "repository",
      name: "ada-example/tidemark",
      enabled: false,
    });
    const found = await service.search(root);
    expect(asked).toEqual(["ada-example"]);
    expect(states(found)).toEqual({
      "ada-example/tidemark": false,
      "ada-example/forked": false,
      "other-org/library": false,
      "ada-example/notes": false,
    });
    expect(found.searchedAt).toBe("2026-05-02T00:00:00.000Z");
    expect(states(await service.view(root))).toEqual(states(found));
  });

  it("takes no account as the person's when the evidence names several and no contact line does", async () => {
    const { service, asked } = build({
      contacts: [],
      texts: ["github.com/ada-example github.com/grace-example github.com/ada-example/tidemark"],
    });
    const found = await service.search(root);
    expect(asked).toEqual([]);
    expect(states(found)).toEqual({ "ada-example/tidemark": false });
  });

  it("adds an address the person types and refuses one that is no repository", async () => {
    const { service } = build();
    const added = await service.change(root, {
      kind: "add",
      address: "https://github.com/other-org/tool",
    });
    expect(added.repositories[0]).toEqual({
      name: "other-org/tool",
      origin: "person",
      yours: false,
      enabled: true,
    });
    await expect(
      service.change(root, { kind: "add", address: "https://example.test/x" }),
    ).rejects.toMatchObject({ code: "invalid_repository_address" });
    await expect(
      service.change(root, { kind: "repository", name: "a/unknown", enabled: true }),
    ).rejects.toMatchObject({ code: "repository_not_found" });
  });

  it("asks for a first read of what is on, and for another only on request", async () => {
    const { service } = build();
    const name = "ada-example/tidemark";
    const waiting = (settings: {
      repositories: readonly { name: string; requestedAt?: string | undefined }[];
    }) => settings.repositories.filter((entry) => entry.requestedAt).map((entry) => entry.name);
    await expect(service.requestReads(root, [name])).rejects.toMatchObject({ code: "reading_off" });
    expect(waiting(await service.change(root, { kind: "switch", enabled: true }))).toEqual([
      name,
      "ada-example/forked",
    ]);
    expect(
      waiting(await service.change(root, { kind: "repository", name, enabled: false })),
    ).toEqual(["ada-example/forked"]);
    // One that is off refuses the whole request.
    await expect(service.requestReads(root, ["ada-example/forked", name])).rejects.toMatchObject({
      code: "reading_off",
    });
    await service.change(root, { kind: "repository", name, enabled: true });
    expect(
      waiting(await service.requestReads(root, [name.toUpperCase(), "ada-example/forked"])),
    ).toEqual([name, "ada-example/forked"]);
    await service.change(root, { kind: "repository", name, enabled: false });
    await expect(service.requestReads(root, [name])).rejects.toMatchObject({ code: "reading_off" });
    await expect(service.requestReads(root, ["a/unknown"])).rejects.toMatchObject({
      code: "repository_not_found",
    });
    expect(waiting(await service.change(root, { kind: "switch", enabled: false }))).toEqual([]);
  });

  it("keeps at most ten on", async () => {
    const names = Array.from({ length: 12 }, (_, index) => `github.com/ada-example/r${index}`);
    const { service } = build({ contacts: ["github.com/ada-example"], texts: names });
    const view = await service.view(root);
    expect(view.repositories.filter((entry) => entry.enabled)).toHaveLength(10);
    await expect(
      service.change(root, { kind: "repository", name: "ada-example/r11", enabled: true }),
    ).rejects.toMatchObject({ code: "too_many_repositories" });
  });

  it("goes on without a closed account and stops when GitHub is busy", async () => {
    const gone = build(evidence, () => {
      throw new GithubReadError("not-found");
    });
    expect((await gone.service.search(root)).repositories).toHaveLength(3);
    const busy = build(evidence, () => {
      throw new GithubReadError("rate-limited");
    });
    await expect(busy.service.search(root)).rejects.toMatchObject({ code: "rate-limited" });
    expect(busy.docs.size).toBe(0);
  });
});
