import { containsSecretLikeContent } from "@draft-loop/schemas/work-journal";
import { screenTextWithRules } from "./content-screening-rules.js";
import { githubRepositoryNamePattern } from "./github-addresses.js";
import type { UrlFetcher } from "./pinned-url-fetcher.js";

/**
 * Reads one public GitHub repository the way a person skims it (#4200): its README, documentation,
 * package files, releases, merged pull requests and the person's own commit counts. It never asks
 * for source code: only paths `isRepositoryDocument` and `isPackageFile` accept are fetched.
 *
 * Every request goes through the host's URL fetcher, so a hosted server reaches GitHub only
 * through its page fetcher. No credential is sent, and a private repository answers "not found".
 */

/** The most text one read collects, about 45,000 tokens. */
export const maximumRepositoryCharacters = 160_000;
/** The most of a README or an index page that is kept. */
export const maximumDocumentCharacters = 14_000;
/** The most of any other page: what it is about comes first, and more pages fit. */
const maximumPageCharacters = 5_000;
const maximumDocuments = 30;
const maximumPackageFiles = 6;
const maximumReleases = 3;
const maximumPackageCharacters = 3_000;
/** The share of the text kept for pull requests, so long documentation cannot crowd them out. */
const pullRequestCharacters = 35_000;
/** The most text a read of only what is new collects: one or two model calls. */
export const maximumUpdateCharacters = 60_000;
const maximumPullRequestBody = 900;
const maximumReleaseBody = 1_500;
const requestTimeoutMs = 15_000;
const maximumResponseCharacters = 4 * 1024 * 1024;

export type GithubReadErrorCode =
  /** No public repository or account by that name. */
  | "not-found"
  /** GitHub asked to slow down; the same read works later. */
  | "rate-limited"
  /** GitHub did not answer, or answered something else than expected. */
  | "unavailable";

export class GithubReadError extends Error {
  override readonly name = "GithubReadError";
  constructor(readonly code: GithubReadErrorCode) {
    super(`GitHub read failed (${code}).`);
  }
}

export interface GithubRepositorySummary {
  readonly name: string;
  readonly description: string;
  readonly fork: boolean;
  readonly archived: boolean;
  readonly pushedAt: string;
}

/** One text a fact may quote, with the public address that shows it. */
export interface RepositoryDocument {
  readonly kind: "document" | "decision" | "package" | "release" | "pull-request";
  /** A path, `release v1.2.0` or `pull request #12`. */
  readonly label: string;
  readonly url: string;
  readonly text: string;
  /** Whether the person wrote it, which only a pull request says. */
  readonly byPerson?: boolean;
  /** When a release was published or a pull request merged. */
  readonly date?: string;
}

/** What GitHub counts for the person; a figure it did not answer is left out. */
export interface RepositoryContribution {
  readonly login: string;
  readonly commits?: number;
  readonly totalCommits?: number;
  readonly otherContributors?: number;
  readonly firstCommit?: string;
  readonly lastCommit?: string;
  /** Of the person's newest commits, how many name an AI coding agent as co-author. */
  readonly agentCoAuthored?: { readonly commits: number; readonly of: number };
}

/** An earlier read: only what came after it is read again. */
export interface EarlierRepositoryRead {
  readonly commit: string;
  readonly at: string;
}

export interface RepositoryMaterial {
  readonly repository: GithubRepositorySummary & {
    readonly url: string;
    readonly commit: string;
    readonly topics: readonly string[];
    readonly homepage?: string;
  };
  readonly contribution?: RepositoryContribution;
  readonly documents: readonly RepositoryDocument[];
  /** Passages left out because they look like a secret or an instruction to a model. */
  readonly leftOut: number;
}

export interface GithubReader {
  /** The account's own public repositories, newest push first; forks included and marked. */
  readonly listRepositories: (login: string) => Promise<readonly GithubRepositorySummary[]>;
  /** The newest commit of the default branch, which says whether anything changed. */
  readonly head: (name: string) => Promise<{ readonly commit: string; readonly pushedAt: string }>;
  readonly read: (
    name: string,
    options?: { readonly login?: string; readonly since?: EarlierRepositoryRead },
  ) => Promise<RepositoryMaterial>;
}

type Json = Record<string, unknown>;

const record = (value: unknown): Json =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(record) : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const count = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;

/** Folders whose Markdown is planning, legal, generated or a translation, not what the project is. */
const skippedFolders =
  /(?:^|\/)(?:node_modules|vendor|third_party|dist|build|archive|archives|legal|licenses|sprints?|plans?|proposals?|rfcs?|notes|meetings?|templates?|fixtures?|tests?|examples?|i18n|locales?|translations?|\.[^/]+)\//iu;
const skippedNames =
  /(?:^|\/)(?:code_of_conduct|contributing|license|security|support|agents|claude|gemini|copilot-instructions|pull_request_template|issue_template)\.[a-z]+$/iu;

/** Whether a path is documentation a read may fetch. */
export function isRepositoryDocument(path: string): boolean {
  if (skippedFolders.test(path) || skippedNames.test(path)) return false;
  if (/(?:^|\/)readme(?:\.(?:md|markdown|mdx|txt|rst))?$/iu.test(path)) return true;
  if (/^(?:changelog|releases|release_notes|architecture|status|roadmap)\.(?:md|mdx)$/iu.test(path))
    return true;
  return /^(?:docs?|documentation)\/.+\.mdx?$/iu.test(path);
}

/** Whether a path is a package manifest, which names a project's stack. */
export function isPackageFile(path: string): boolean {
  if (skippedFolders.test(path)) return false;
  return /(?:^|\/)(?:package\.json|pyproject\.toml|requirements\.txt|go\.mod|Cargo\.toml|Gemfile|pom\.xml|build\.gradle(?:\.kts)?|composer\.json)$/u.test(
    path,
  );
}

/** Pages on running, changing or planning a project, read after the ones on what it does. */
const howToPage =
  /(?:^|\/)(?:operations|deployment|engineering|strategy|design|brand)\/|(?:^|\/)(?:roadmap|vision|strategy|getting-started|troubleshooting|configuration[\w-]*|testing|extending|releasing|delivery-plan|[\w-]*backlog)\.mdx?$/iu;

/** A recorded design decision, by the folders projects keep them in. */
const decisionPage =
  /(?:^|\/)(?:adrs?|decisions|decision-records)\/(?!readme\.|index\.|template)[^/]+\.mdx?$/iu;
const maximumDecisions = 8;
const maximumDecisionCharacters = 1_800;

/** The first decisions, which shaped the project, and the newest: their names are numbered or dated. */
function chosenDecisions(paths: readonly string[]): string[] {
  const sorted = paths.filter((path) => decisionPage.test(path)).sort();
  return sorted.length <= maximumDecisions
    ? sorted
    : [...sorted.slice(0, 2), ...sorted.slice(2 - maximumDecisions)];
}

/** A decision's title and what was decided; empty for one that is not in force. */
export function decisionText(content: string): string {
  const head = content.slice(0, 800);
  if (/\bstatus\b[^\n]{0,40}\b(?:proposed|draft|rejected|superseded|deprecated)\b/iu.test(head)) {
    return "";
  }
  const lines = content.split("\n");
  const title = lines.find((line) => line.startsWith("# ")) ?? "";
  const start = lines.findIndex((line) => /^##\s+(?:the\s+)?decision/iu.test(line));
  if (start < 0) return content.slice(0, maximumDecisionCharacters);
  const length = lines.slice(start + 1).findIndex((line) => /^##\s/u.test(line));
  const decided = lines.slice(start, length < 0 ? undefined : start + 1 + length).join("\n");
  return `${title}\n\n${decided}`.slice(0, maximumDecisionCharacters);
}

const maximumLinkCharacters = 300;

/** The documentation a page links to, in its order: how its authors rank their own pages. */
export function linkedDocuments(path: string, content: string): string[] {
  const linked = new Set<string>();
  // Cut by hand: one pattern over a whole page would be slow on a page made to be slow.
  for (const link of content.split("](").slice(1)) {
    const target = link.slice(0, maximumLinkCharacters).split(/[)\s#]/u, 1)[0] ?? "";
    if (!/\.mdx?$/iu.test(target)) continue;
    // Only the repository's own pages: no other site, no path from a site's root.
    if (/^[a-z][a-z+.-]*:|^\//iu.test(target)) continue;
    const base = `https://repository.invalid/${path}`;
    linked.add(decodeURIComponentSafe(new URL(target, base).pathname.slice(1)));
  }
  return [...linked];
}

const decodeURIComponentSafe = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** How many pages of one directory are read before another directory gets its turn. */
const pagesPerTurn = 4;

/** The same pages, a few of each directory at a time, so one large area never fills the read. */
function inTurns(paths: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return paths
    .map((path) => {
      const directory = path.slice(0, path.lastIndexOf("/") + 1);
      const position = seen.get(directory) ?? 0;
      seen.set(directory, position + 1);
      return { path, turn: Math.floor(position / pagesPerTurn) };
    })
    .sort((left, right) => left.turn - right.turn)
    .map(({ path }) => path);
}

const depth = (path: string) => path.split("/").length;

/** Lower comes first: the README, then indexes and pages that say what the project does. */
function documentRank(path: string): number {
  const lower = path.toLowerCase();
  if (/^readme(?:\.|$)/u.test(lower)) return 0;
  if (/^docs?\/(?:features\/)?(?:readme|index|status|overview)\.mdx?$/u.test(lower)) return 1;
  if (/^(?:status|architecture|changelog|releases|release_notes)\./u.test(lower)) return 2;
  if (/(?:^|\/)(?:overview|status|architecture)\.mdx?$/u.test(lower)) return 3;
  if (/\/features?\//u.test(lower)) return 4;
  if (/\/(?:architecture|reference|guide|guides|evaluation|eval|security)\//u.test(lower)) return 5;
  if (/(?:^|\/)readme\./u.test(lower)) return 6;
  return 7;
}

function ordered(paths: readonly string[], rank: (path: string) => number): string[] {
  return [...paths].sort(
    (left, right) =>
      rank(left) - rank(right) || depth(left) - depth(right) || (left < right ? -1 : 1),
  );
}

/** A manifest cut to what names the stack: a `package.json` keeps only names and dependencies. */
function packageText(path: string, content: string): string {
  if (!path.endsWith("package.json")) return content.slice(0, maximumPackageCharacters);
  let parsed: Json;
  try {
    parsed = record(JSON.parse(content));
  } catch {
    return "";
  }
  const kept = Object.fromEntries(
    ["name", "description", "dependencies", "devDependencies"].flatMap((key) =>
      parsed[key] === undefined ? [] : [[key, parsed[key]]],
    ),
  );
  return JSON.stringify(kept, null, 1).slice(0, maximumPackageCharacters);
}

const agentCoAuthor =
  /co-authored-by:[^\n]*\b(?:claude|codex|copilot|cursor|gemini|devin|openai|anthropic)\b|generated with \[?(?:claude code|codex)/iu;

/** Pull request text without attribution lines, checklists and comments. */
function pullRequestText(title: string, body: string): string {
  const kept = body
    .replace(/<!--[\s\S]*?(?:-->|$)/gu, "")
    .split("\n")
    .filter(
      (line) =>
        !/^\s*(?:- \[[ x]\]|co-authored-by:|https:\/\/claude\.ai|🤖|_requested by)/iu.test(line),
    )
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
  return `${title}\n\n${kept}`.trim().slice(0, maximumPullRequestBody);
}

/** Work a CV would never name: dependency updates, releases, formatting. */
const routineTitle =
  /^(?:chore|build|ci|style|test|tests|docs|refactor|revert|bump|merge)\b|\bbump\b.*\bfrom\b|dependabot/iu;

const featureTitle = /^feat(?:ure)?\b/iu;

/**
 * A document without the paragraphs that look like a secret or an instruction to a model. A page
 * about prompts keeps the rest of its text; the facts are checked against what is kept.
 */
export function screenedRepositoryText(content: string): {
  readonly text: string;
  readonly leftOut: number;
} {
  const paragraphs = content.split(/\n\s*\n/u);
  const kept = paragraphs.filter(
    (paragraph) =>
      !containsSecretLikeContent(paragraph) && screenTextWithRules(paragraph).length === 0,
  );
  // A phrase split over two paragraphs shows only in the whole, so such a document goes.
  const text = kept.join("\n\n");
  if (screenTextWithRules(text).length > 0) return { text: "", leftOut: paragraphs.length };
  return { text, leftOut: paragraphs.length - kept.length };
}

async function bounded(response: Response): Promise<string> {
  const content = await response.text();
  if (content.length > maximumResponseCharacters) throw new GithubReadError("unavailable");
  return content;
}

export function createGithubReader(fetcher: UrlFetcher): GithubReader {
  const get = async (url: string, hop = 0): Promise<Response> => {
    let response: Response;
    try {
      response = await fetcher(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch {
      throw new GithubReadError("unavailable");
    }
    if (response.status === 200) return response;
    void response.body?.cancel().catch(() => undefined);
    if ([301, 302, 307, 308].includes(response.status) && hop < 2) {
      const location = response.headers.get("location");
      const next = location === null ? undefined : new URL(location, url);
      // A renamed repository moves inside the same host; anywhere else is not followed.
      if (next !== undefined && next.host === new URL(url).host && next.protocol === "https:") {
        return get(next.href, hop + 1);
      }
    }
    if (response.status === 404 || response.status === 451) throw new GithubReadError("not-found");
    if (response.status === 403 || response.status === 429) {
      throw new GithubReadError("rate-limited");
    }
    throw new GithubReadError("unavailable");
  };
  const api = async (path: string): Promise<unknown> => {
    const content = await bounded(await get(`https://api.github.com${path}`));
    try {
      return JSON.parse(content);
    } catch {
      throw new GithubReadError("unavailable");
    }
  };
  /** An answer the read can do without: only being told to slow down stops it. */
  const optional = async (path: string): Promise<unknown> => {
    try {
      return await api(path);
    } catch (error) {
      if (error instanceof GithubReadError && error.code !== "rate-limited") return undefined;
      throw error;
    }
  };
  const summary = (value: unknown): GithubRepositorySummary => {
    const repository = record(value);
    const name = text(repository.full_name);
    if (!githubRepositoryNamePattern.test(name)) throw new GithubReadError("unavailable");
    return {
      name,
      description: text(repository.description).slice(0, 400),
      fork: repository.fork === true,
      archived: repository.archived === true,
      pushedAt: text(repository.pushed_at),
    };
  };
  const requireName = (name: string) => {
    if (!githubRepositoryNamePattern.test(name)) throw new GithubReadError("not-found");
  };
  const commitOf = async (name: string, branch: string): Promise<string> => {
    const commit = text(
      record(await api(`/repos/${name}/commits/${encodeURIComponent(branch)}`)).sha,
    );
    if (!/^[0-9a-f]{40,64}$/u.test(commit)) throw new GithubReadError("unavailable");
    return commit;
  };

  const contributionOf = async (
    name: string,
    login: string,
  ): Promise<RepositoryContribution | undefined> => {
    const contributors = list(await optional(`/repos/${name}/contributors?per_page=100`)).filter(
      ({ type }) => type !== "Bot",
    );
    const same = (value: unknown) => text(value).toLowerCase() === login.toLowerCase();
    const commits = count(contributors.find((entry) => same(entry.login))?.contributions);
    if (commits === undefined || commits === 0) return undefined;
    const mine = `/repos/${name}/commits?author=${encodeURIComponent(login)}`;
    const newest = list(await optional(`${mine}&per_page=100`)).map((entry) =>
      record(entry.commit),
    );
    const oldest =
      commits <= newest.length
        ? newest.at(-1)
        : record(list(await optional(`${mine}&per_page=1&page=${commits}`))[0]?.commit);
    const day = (commit: Json | undefined) =>
      /^\d{4}-\d{2}-\d{2}/u.exec(text(record(commit?.author).date))?.[0];
    const firstCommit = day(oldest);
    const lastCommit = day(newest[0]);
    return {
      login,
      commits,
      totalCommits: contributors.reduce(
        (total, entry) => total + (count(entry.contributions) ?? 0),
        0,
      ),
      otherContributors: contributors.length - 1,
      ...(firstCommit === undefined ? {} : { firstCommit }),
      ...(lastCommit === undefined ? {} : { lastCommit }),
      ...(newest.length === 0
        ? {}
        : {
            agentCoAuthored: {
              commits: newest.filter((commit) => agentCoAuthor.test(text(commit.message))).length,
              of: newest.length,
            },
          }),
    };
  };

  return {
    listRepositories: async (login) => {
      if (!/^[A-Za-z0-9-]{1,39}$/u.test(login)) throw new GithubReadError("not-found");
      const found = list(await api(`/users/${login}/repos?type=owner&sort=pushed&per_page=100`));
      return found.map(summary);
    },
    head: async (name) => {
      requireName(name);
      const repository = record(await api(`/repos/${name}`));
      return {
        commit: await commitOf(summary(repository).name, text(repository.default_branch)),
        pushedAt: text(repository.pushed_at),
      };
    },
    read: async (requested, options = {}) => {
      requireName(requested);
      const raw = record(await api(`/repos/${requested}`));
      const repository = summary(raw);
      const { name } = repository;
      const url = `https://github.com/${name}`;
      const commit = await commitOf(name, text(raw.default_branch));
      const { since } = options;
      const total = since === undefined ? maximumRepositoryCharacters : maximumUpdateCharacters;
      /** The files of a commit with the hash of each one's content. */
      const filesAt = async (at: string) =>
        new Map(
          list(record(await optional(`/repos/${name}/git/trees/${at}?recursive=1`)).tree)
            .filter(({ type }) => type === "blob")
            .map(({ path, sha }) => [text(path), text(sha)]),
        );
      const listed = await filesAt(commit);
      const earlier = since === undefined ? undefined : await filesAt(since.commit);
      const isNew = (path: string): boolean => {
        if (earlier === undefined) return true;
        // Without the earlier files, only the entry pages are read again.
        if (earlier.size === 0) return isRepositoryDocument(path) && documentRank(path) <= 1;
        return earlier.get(path) !== listed.get(path);
      };
      // A tree too large to list still has a README at its root.
      const files = listed.size === 0 ? ["README.md"] : [...listed.keys()].filter(isNew);
      const isRecent = (at: unknown) => since === undefined || text(at) >= since.at;
      const file = async (path: string): Promise<string | undefined> => {
        const encoded = path.split("/").map(encodeURIComponent).join("/");
        try {
          return await bounded(
            await get(`https://raw.githubusercontent.com/${name}/${commit}/${encoded}`),
          );
        } catch (error) {
          if (error instanceof GithubReadError && error.code !== "rate-limited") return undefined;
          throw error;
        }
      };
      const shownAt = (path: string) =>
        `${url}/blob/${commit}/${path.split("/").map(encodeURIComponent).join("/")}`;

      const documents: RepositoryDocument[] = [];
      let used = 0;
      let leftOut = 0;
      const add = (document: RepositoryDocument, limit: number): boolean => {
        if (used + document.text.length > limit) return false;
        const screened = screenedRepositoryText(document.text);
        leftOut += screened.leftOut;
        if (screened.text.trim() === "") return true;
        documents.push({ ...document, text: screened.text });
        used += screened.text.length;
        return true;
      };

      for (const path of ordered(files.filter(isPackageFile), depth).slice(
        0,
        maximumPackageFiles,
      )) {
        const content = await file(path);
        if (content === undefined) continue;
        add(
          { kind: "package", label: path, url: shownAt(path), text: packageText(path, content) },
          total,
        );
      }

      for (const release of list(
        await optional(`/repos/${name}/releases?per_page=${maximumReleases}`),
      )) {
        if (release.draft === true || !isRecent(release.published_at)) continue;
        const tag = text(release.tag_name);
        const date = text(release.published_at).slice(0, 10);
        add(
          {
            kind: "release",
            label: `release ${tag}`,
            url: `${url}/releases/tag/${encodeURIComponent(tag)}`,
            text: `${text(release.name) || tag}\n\n${text(release.body)}`.slice(
              0,
              maximumReleaseBody,
            ),
            ...(date === "" ? {} : { date }),
          },
          total,
        );
      }

      const pullStart = used;
      const pulls = list(
        await optional(`/repos/${name}/pulls?state=closed&sort=updated&direction=desc&per_page=80`),
      )
        .filter(
          (pull) =>
            text(pull.merged_at) !== "" &&
            isRecent(pull.merged_at) &&
            !routineTitle.test(text(pull.title)),
        )
        // New features first, then the newest: a busy month of fixes must not hide them.
        .sort(
          (left, right) =>
            Number(featureTitle.test(text(right.title))) -
              Number(featureTitle.test(text(left.title))) ||
            (text(left.merged_at) < text(right.merged_at) ? 1 : -1),
        );
      for (const pull of pulls) {
        const number = count(pull.number);
        if (number === undefined) continue;
        const author = record(pull.user);
        const byPerson =
          options.login !== undefined &&
          text(author.login).toLowerCase() === options.login.toLowerCase();
        const added = add(
          {
            kind: "pull-request",
            label: `pull request #${number}`,
            url: `${url}/pull/${number}`,
            text: pullRequestText(text(pull.title), text(pull.body)),
            byPerson,
            date: text(pull.merged_at).slice(0, 10),
          },
          pullStart + pullRequestCharacters,
        );
        if (!added) break;
      }

      let fetched = 0;
      /** Reads one page; undefined once no more fits. */
      const page = async (
        path: string,
        limit: number,
        kind: "document" | "decision" = "document",
      ): Promise<string | undefined> => {
        if (fetched >= maximumDocuments || used >= total - 1_000) {
          return undefined;
        }
        const content = await file(path);
        if (content === undefined) return "";
        fetched += 1;
        const room = Math.min(limit, total - used);
        add(
          {
            kind,
            label: path,
            url: shownAt(path),
            text: (kind === "decision" ? decisionText(content) : content).slice(0, room),
          },
          total,
        );
        return content;
      };
      const pages = ordered(files.filter(isRepositoryDocument), documentRank);
      const entries = pages.filter((path) => documentRank(path) <= 1);
      const linked: string[] = [];
      for (const path of entries) {
        linked.push(...linkedDocuments(path, (await page(path, maximumDocumentCharacters)) ?? ""));
      }
      const offered = new Set(pages);
      const own = [...new Set(linked)].filter((path) => offered.has(path));
      const rest = new Set([...inTurns(own), ...pages]);
      for (const path of entries) rest.delete(path);
      for (const path of chosenDecisions(pages)) {
        if ((await page(path, maximumDecisionCharacters, "decision")) === undefined) break;
      }
      for (const path of pages) if (decisionPage.test(path)) rest.delete(path);
      const chosen = [...rest];
      for (const path of [
        ...chosen.filter((candidate) => !howToPage.test(candidate)),
        ...chosen.filter((candidate) => howToPage.test(candidate)),
      ]) {
        if ((await page(path, maximumPageCharacters)) === undefined) break;
      }

      const contribution =
        options.login === undefined ? undefined : await contributionOf(name, options.login);
      const homepage = text(raw.homepage).trim();
      return {
        repository: {
          ...repository,
          url,
          commit,
          topics: (Array.isArray(raw.topics) ? raw.topics : []).map(text).filter(Boolean),
          ...(homepage.startsWith("https://") ? { homepage } : {}),
        },
        ...(contribution === undefined ? {} : { contribution }),
        documents,
        leftOut,
      };
    },
  };
}
