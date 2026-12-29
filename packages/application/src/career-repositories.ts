/**
 * Which code repositories Redakloop may read for career facts (#4200). It finds the GitHub
 * addresses the career evidence names, lists the person's public repositories, and keeps the
 * person's switches as the `career-repositories.json` workspace setting.
 *
 * A repository starts on only when the evidence names it and its owner is the person's own
 * account. Forks, other people's repositories and the rest of the account start off, and nothing
 * is read at all until the person turns the main switch on.
 */
import { githubAddressesIn, githubRepositoryOf } from "@draft-loop/ingestion/github-addresses";
import {
  GithubReadError,
  type GithubReader,
  type GithubRepositorySummary,
} from "@draft-loop/ingestion/github-repository";
import {
  type CareerRepositoriesChange,
  type CareerRepositoriesSettings,
  type CareerRepository,
  careerRepositoriesSettingsSchema,
  emptyCareerRepositories,
  maximumCareerRepositories,
  maximumEnabledCareerRepositories,
} from "@draft-loop/schemas/career-repositories";
import type { WorkspaceSettingsPort } from "@draft-loop/storage";
import { CliUserError } from "./cli-user-error.js";

const settingName = "career-repositories.json";

/** A fact a repository's reads added, with the profile field that says what it is about. */
export interface CareerRepositoryFact {
  readonly text: string;
  readonly field: string;
}

/** The career evidence a search reads, as text on this server only. */
export interface CareerRepositoryEvidence {
  /** The profile's contact lines and approved links, which name the person's own accounts. */
  readonly contacts: readonly string[];
  /** Everything else: other facts, their quotes and the text sources. */
  readonly texts: readonly string[];
  /** The profile's facts by usage key, which say what a repository's reads added. */
  readonly facts?: ReadonlyMap<string, CareerRepositoryFact>;
}

export type CareerRepositoriesErrorCode =
  | "repository_not_found"
  | "reading_off"
  | "invalid_repository_address"
  | "too_many_repositories";

export class CareerRepositoriesError extends Error {
  override readonly name = "CareerRepositoriesError";
  constructor(
    readonly code: CareerRepositoriesErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export async function readCareerRepositories(
  settings: WorkspaceSettingsPort,
  root: string,
): Promise<CareerRepositoriesSettings> {
  const text = await settings.read(root, settingName);
  if (text === undefined) return emptyCareerRepositories;
  try {
    return careerRepositoriesSettingsSchema.parse(JSON.parse(text));
  } catch {
    throw new CliUserError("The repositories setting is invalid.");
  }
}

export async function writeCareerRepositories(
  settings: WorkspaceSettingsPort,
  root: string,
  next: CareerRepositoriesSettings,
): Promise<CareerRepositoriesSettings> {
  const checked = careerRepositoriesSettingsSchema.parse(next);
  await settings.write(root, settingName, `${JSON.stringify(checked)}\n`);
  return checked;
}

const key = (name: string) => name.toLowerCase();
const ownerOf = (name: string) => key(name.slice(0, name.indexOf("/")));

/**
 * The person's own accounts. A contact line or an approved link says so; without one, a single
 * profile address in the evidence does. Several with no contact line could be colleagues.
 */
function personLogins(evidence: CareerRepositoryEvidence): readonly string[] {
  const stated = githubAddressesIn(evidence.contacts).logins;
  if (stated.length > 0) return stated.slice(0, 10);
  const named = githubAddressesIn(evidence.texts).logins;
  return named.length === 1 ? named : [];
}

/** The saved list with what the evidence and, when asked, GitHub name now. */
export function mergeCareerRepositories(
  current: CareerRepositoriesSettings,
  evidence: CareerRepositoryEvidence,
  accounts: readonly GithubRepositorySummary[] = [],
): CareerRepositoriesSettings {
  const logins = personLogins(evidence);
  const own = new Set(logins.map(key));
  const listed = new Map(accounts.map((entry) => [key(entry.name), entry]));
  const kept = new Map<string, CareerRepository>();
  let enabled = current.repositories.filter((entry) => entry.enabled).length;

  const detailed = (entry: CareerRepository): CareerRepository => {
    const found = listed.get(key(entry.name));
    if (found === undefined) return entry;
    return {
      ...entry,
      fork: found.fork,
      ...(found.description === "" ? {} : { description: found.description }),
      ...(found.pushedAt === "" ? {} : { pushedAt: found.pushedAt }),
    };
  };
  for (const entry of current.repositories) {
    const next = detailed({ ...entry, yours: own.has(ownerOf(entry.name)) });
    // Started on before GitHub said it is a fork; a fork the person added stays as they chose.
    const turnedOutFork =
      entry.fork === undefined && next.fork === true && entry.origin !== "person";
    if (turnedOutFork && entry.enabled) enabled -= 1;
    kept.set(key(entry.name), turnedOutFork ? { ...next, enabled: false } : next);
  }
  const add = (name: string, origin: CareerRepository["origin"]) => {
    if (kept.has(key(name)) || kept.size >= maximumCareerRepositories) return;
    const yours = own.has(ownerOf(name));
    const entry = detailed({ name, origin, yours, enabled: false });
    const starts =
      origin === "evidence" &&
      yours &&
      entry.fork !== true &&
      enabled < maximumEnabledCareerRepositories;
    if (starts) enabled += 1;
    kept.set(key(name), { ...entry, enabled: starts });
  };
  const named = githubAddressesIn([...evidence.contacts, ...evidence.texts]).repositories;
  for (const name of named) add(listed.get(key(name))?.name ?? name, "evidence");
  for (const { name, fork } of accounts) if (!fork) add(name, "account");
  return { ...current, logins: [...logins], repositories: [...kept.values()] };
}

/** The list with a read asked for on every repository that is on and was never read. */
function withFirstReads(
  settings: CareerRepositoriesSettings,
  requestedAt: string,
): CareerRepositoriesSettings {
  if (!settings.enabled) return settings;
  return {
    ...settings,
    repositories: settings.repositories.map((entry) =>
      entry.enabled && entry.lastRead === undefined && entry.requestedAt === undefined
        ? { ...entry, requestedAt }
        : entry,
    ),
  };
}

/** A repository that is off waits for no read. */
const unasked = ({ requestedAt: _, reading: __, ...entry }: CareerRepository): CareerRepository =>
  entry;

/** A list as a screen shows it: each repository with the facts of its reads the profile holds. */
export interface CareerRepositoriesView {
  readonly settings: CareerRepositoriesSettings;
  readonly facts: ReadonlyMap<string, readonly CareerRepositoryFact[]>;
}

export interface CareerRepositoriesService {
  /** The saved list with the facts each repository added. */
  readonly describe: (root: string) => Promise<CareerRepositoriesView>;
  /** Asks for a read of each named repository, all of them on; the worker makes them in turn. */
  readonly requestReads: (
    root: string,
    names: readonly string[],
  ) => Promise<CareerRepositoriesSettings>;
  /** The saved switches with the repositories the evidence names now; asks GitHub nothing. */
  readonly view: (root: string) => Promise<CareerRepositoriesSettings>;
  /** Lists the person's public repositories on GitHub and saves what was found. */
  readonly search: (root: string) => Promise<CareerRepositoriesSettings>;
  readonly change: (
    root: string,
    change: CareerRepositoriesChange,
  ) => Promise<CareerRepositoriesSettings>;
}

export interface CareerRepositoriesOptions {
  readonly settings: WorkspaceSettingsPort;
  readonly evidence: (root: string) => Promise<CareerRepositoryEvidence>;
  readonly reader: Pick<GithubReader, "listRepositories">;
  readonly now?: () => Date;
}

export function createCareerRepositories(
  options: CareerRepositoriesOptions,
): CareerRepositoriesService {
  const { settings, evidence, reader } = options;
  const now = options.now ?? (() => new Date());
  const view = async (root: string) =>
    mergeCareerRepositories(await readCareerRepositories(settings, root), await evidence(root));
  return {
    view,
    describe: async (root) => {
      const found = await evidence(root);
      const listed = mergeCareerRepositories(await readCareerRepositories(settings, root), found);
      return {
        settings: listed,
        facts: new Map(
          listed.repositories.map(({ name, factKeys }) => [
            name,
            (factKeys ?? []).flatMap((factKey) => found.facts?.get(factKey) ?? []),
          ]),
        ),
      };
    },
    requestReads: async (root, names) => {
      const current = await view(root);
      const wanted = new Set(names.map(key));
      const asked = current.repositories.filter((entry) => wanted.has(key(entry.name)));
      if (asked.length < wanted.size) {
        throw new CareerRepositoriesError(
          "repository_not_found",
          "No such repository in the list.",
        );
      }
      if (!current.enabled || asked.some((entry) => !entry.enabled)) {
        throw new CareerRepositoriesError("reading_off", "Turn reading on for it first.");
      }
      return writeCareerRepositories(settings, root, {
        ...current,
        repositories: current.repositories.map((entry) =>
          asked.includes(entry) ? { ...unasked(entry), requestedAt: now().toISOString() } : entry,
        ),
      });
    },
    search: async (root) => {
      const found = await evidence(root);
      const accounts: GithubRepositorySummary[] = [];
      for (const login of personLogins(found)) {
        try {
          accounts.push(...(await reader.listRepositories(login)));
        } catch (error) {
          // An account that was renamed or closed names nothing; the other ones still count.
          if (!(error instanceof GithubReadError) || error.code !== "not-found") throw error;
        }
      }
      // Read after the slow part, so a switch the person moved meanwhile is kept.
      const current = await readCareerRepositories(settings, root);
      const at = now().toISOString();
      return writeCareerRepositories(settings, root, {
        ...withFirstReads(mergeCareerRepositories(current, found, accounts), at),
        searchedAt: at,
      });
    },
    change: async (root, change) => {
      const current = await view(root);
      if (change.kind === "switch") {
        const switched = { ...current, enabled: change.enabled };
        return writeCareerRepositories(
          settings,
          root,
          change.enabled
            ? withFirstReads(switched, now().toISOString())
            : { ...switched, repositories: switched.repositories.map(unasked) },
        );
      }
      const name = change.kind === "add" ? githubRepositoryOf(change.address) : change.name;
      if (name === undefined) {
        throw new CareerRepositoriesError(
          "invalid_repository_address",
          "Give a repository address such as github.com/owner/name.",
        );
      }
      const enabled = change.kind === "add" ? true : change.enabled;
      const held = current.repositories.find((entry) => key(entry.name) === key(name));
      if (held === undefined && change.kind === "repository") {
        throw new CareerRepositoriesError(
          "repository_not_found",
          "No such repository in the list.",
        );
      }
      const others = current.repositories.filter((entry) => entry !== held);
      if (
        (enabled &&
          others.filter((entry) => entry.enabled).length >= maximumEnabledCareerRepositories) ||
        (held === undefined && others.length >= maximumCareerRepositories)
      ) {
        throw new CareerRepositoriesError(
          "too_many_repositories",
          `At most ${maximumEnabledCareerRepositories} repositories can be on. Turn one off first.`,
        );
      }
      const repositories =
        held === undefined
          ? [
              {
                name,
                origin: "person" as const,
                yours: current.logins.some((login) => key(login) === ownerOf(name)),
                enabled,
              },
              ...others,
            ]
          : current.repositories.map((entry) =>
              entry === held ? { ...(enabled ? held : unasked(held)), enabled } : entry,
            );
      return writeCareerRepositories(
        settings,
        root,
        withFirstReads({ ...current, repositories }, now().toISOString()),
      );
    },
  };
}
