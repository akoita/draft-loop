/**
 * GitHub addresses in career evidence (#4200): which accounts and repositories a text names. The
 * text is a person's own document, so an address may end a sentence, sit in brackets or carry a
 * path into the repository. Only github.com addresses count; nothing is fetched here.
 */

/** `owner/name` as GitHub writes it. */
export const githubRepositoryNamePattern =
  /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/u;

const loginPattern = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/u;

/** First path segments of github.com that are GitHub's own pages, never an account. */
const reservedOwners: ReadonlySet<string> = new Set([
  "about",
  "account",
  "apps",
  "collections",
  "contact",
  "customer-stories",
  "customize",
  "dashboard",
  "enterprise",
  "events",
  "explore",
  "features",
  "issues",
  "join",
  "login",
  "logout",
  "marketplace",
  "new",
  "notifications",
  "organizations",
  "orgs",
  "pricing",
  "pulls",
  "readme",
  "search",
  "security",
  "settings",
  "signup",
  "site",
  "sponsors",
  "stars",
  "team",
  "topics",
  "trending",
  "users",
]);

export interface GithubAddresses {
  /** Accounts named by their profile address, in order, each once. */
  readonly logins: readonly string[];
  /** Repositories named as `owner/name`, in order, each once whatever their case. */
  readonly repositories: readonly string[];
}

const address = /\bgithub\.com\/([A-Za-z0-9-]{1,39})(?:\/([A-Za-z0-9._-]{1,100}))?/giu;

/** A repository name without what the sentence or a clone address added after it. */
function repositoryName(segment: string): string {
  let end = segment.length;
  while (end > 0 && segment[end - 1] === ".") end -= 1;
  const name = segment.slice(0, end);
  return name.toLowerCase().endsWith(".git") ? name.slice(0, -4) : name;
}

/** The accounts and repositories the texts name. `gist.` and other subdomains are not read. */
export function githubAddressesIn(texts: Iterable<string>): GithubAddresses {
  const logins = new Map<string, string>();
  const repositories = new Map<string, string>();
  for (const text of texts) {
    for (const match of text.matchAll(address)) {
      const before = text.slice(Math.max(0, (match.index ?? 0) - 5), match.index);
      // Another host that ends in github.com, or one of its subdomains, except www.
      if (/[A-Za-z0-9-]\.?$/u.test(before) && !/www\.$/iu.test(before)) continue;
      const owner = match[1] ?? "";
      if (!loginPattern.test(owner) || reservedOwners.has(owner.toLowerCase())) continue;
      const name = repositoryName(match[2] ?? "");
      if (name === "") {
        if (!logins.has(owner.toLowerCase())) logins.set(owner.toLowerCase(), owner);
        continue;
      }
      const full = `${owner}/${name}`;
      if (!githubRepositoryNamePattern.test(full)) continue;
      if (!repositories.has(full.toLowerCase())) repositories.set(full.toLowerCase(), full);
    }
  }
  return { logins: [...logins.values()], repositories: [...repositories.values()] };
}

/** `owner/name` from what a person typed: an address or the short form. */
export function githubRepositoryOf(input: string): string | undefined {
  const text = input.trim();
  if (githubRepositoryNamePattern.test(text) && !/^(?:www\.)?github\.com\//iu.test(text)) {
    return text;
  }
  return githubAddressesIn([text]).repositories[0];
}
