import type { CanonicalCandidateProfileFact } from "@draft-loop/domain";
import { factUsageKey, fnv1a64, normalizedFactText } from "@draft-loop/domain/fact-usage";
import {
  commitDatesLabel,
  disagreeingStatements,
  type RepositoryFact,
  type RepositoryFactKind,
  sameStatement,
} from "./repository-fact-extraction.js";

/**
 * How a repository's facts enter the career profile (#4201): one Markdown source per read, which
 * holds a passage per fact, and one project fact citing its passage. A passage stands on its own:
 * it names the project, the fact, its status, the file or pull request and the day it was checked,
 * and says when it is the person's own part.
 */

export const repositorySourceMediaType = "text/markdown";

const fields: Readonly<Record<RepositoryFactKind | "contribution", string>> = {
  purpose: "description",
  feature: "feature",
  architecture: "architecture",
  technology: "technology",
  quality: "practice",
  result: "result",
  contribution: "contribution",
};

/** One line without the marks that would make it a heading, a list or hidden HTML. */
const line = (text: string) => text.replace(/[<>|]/gu, "").replace(/\s+/gu, " ").trim();
const sentence = (text: string) => (/[.!?]$/u.test(text) ? text : `${text}.`);

/** The profile fact's value: the statement, with the status a CV has to keep. */
export function repositoryFactValue(fact: RepositoryFact): string {
  const statement = line(fact.statement);
  if (fact.status === "unstated" || new RegExp(`\\b${fact.status}\\b`, "iu").test(statement)) {
    return statement;
  }
  return `${statement.replace(/\.$/u, "")} (${fact.status})`;
}

export function repositoryFactPassage(
  projectName: string,
  fact: RepositoryFact,
  checkedOn: string,
): string {
  const part = fact.about === "person" ? "the candidate's own part" : "what the project does";
  const dated = fact.source.date === undefined ? "" : ` of ${fact.source.date}`;
  return `${line(projectName)} (${part}): ${sentence(repositoryFactValue(fact))} Source: ${line(fact.source.label)}${dated}, checked ${checkedOn}.`;
}

/** The profile fact's place: category `project`, a field by kind, and the value. */
export interface PlannedRepositoryFact {
  readonly key: string;
  readonly field: string;
  readonly value: string;
  readonly passage: string;
  readonly fact?: RepositoryFact;
}

export interface RepositoryFactDisagreement {
  readonly found: string;
  readonly profile: string;
}

export interface RepositoryFactPlan {
  readonly subjectId: string;
  readonly facts: readonly PlannedRepositoryFact[];
  /** Facts the profile states with another figure: shown to the person, never added. */
  readonly disagreements: readonly RepositoryFactDisagreement[];
}

export type ProfileFactText = Pick<
  CanonicalCandidateProfileFact,
  "category" | "subjectId" | "field" | "value"
> & { readonly provenance: readonly { readonly quote?: string }[] };

const namingField = /\b(?:name|title)\b/iu;
const bare = (text: string) => normalizedFactText(text).replace(/[^\p{L}\p{N}]/gu, "");

/** The subject a repository's facts are filed under when the profile has no project for it yet. */
export const repositorySubjectId = (repository: string) =>
  `project-repository-${fnv1a64(repository.toLowerCase())}`;

/** The profile's project, by its name or its repository's address; undefined when none is. */
export function projectSubject(
  profile: readonly ProfileFactText[],
  repository: string | undefined,
  projectName: string,
): string | undefined {
  const projects = profile.filter(
    (fact) => fact.category === "project" && fact.subjectId !== undefined,
  );
  const wanted = new Set([bare(projectName), bare(repository?.split("/")[1] ?? projectName)]);
  const named = projects.find(
    (fact) => namingField.test(fact.field) && wanted.has(bare(fact.value)),
  );
  if (named !== undefined) return named.subjectId;
  if (repository === undefined) return undefined;
  const address = `github.com/${repository.toLowerCase()}`;
  const linked = projects.find((fact) =>
    [fact.value, ...fact.provenance.map(({ quote }) => quote ?? "")].some((text) => {
      const at = text.toLowerCase().indexOf(address);
      return at >= 0 && !/^[a-z0-9_-]/iu.test(text.slice(at + address.length));
    }),
  );
  return linked?.subjectId;
}

/** Which facts to add, given the profile as it is and what the person removed before. */
export function planRepositoryFacts(input: {
  readonly repository: string;
  readonly projectName: string;
  readonly facts: readonly RepositoryFact[];
  readonly profile: readonly ProfileFactText[];
  readonly removed: ReadonlySet<string>;
  readonly checkedOn: string;
}): RepositoryFactPlan {
  const { repository, projectName, profile, removed, checkedOn } = input;
  const existing = projectSubject(profile, repository, projectName);
  const subjectId = existing ?? repositorySubjectId(repository);
  const beside = profile.filter((fact) => fact.subjectId === subjectId).map(({ value }) => value);
  const everywhere = new Set(profile.map(({ value }) => normalizedFactText(value)));
  const planned: PlannedRepositoryFact[] = [];
  const disagreements: RepositoryFactDisagreement[] = [];
  const project = (field: string, value: string, passage: string, fact?: RepositoryFact) => {
    const key = factUsageKey({ category: "project", field, value });
    if (removed.has(key)) return;
    planned.push({ key, field, value, passage, ...(fact === undefined ? {} : { fact }) });
  };
  if (
    !profile.some(
      (fact) =>
        fact.category === "project" && fact.subjectId === subjectId && namingField.test(fact.field),
    )
  ) {
    const name = line(projectName);
    project(
      "name",
      name,
      `${name}: the name of the project in the public repository ${repository}, checked ${checkedOn}.`,
    );
  }
  for (const fact of input.facts) {
    const value = repositoryFactValue(fact);
    if (everywhere.has(normalizedFactText(value))) continue;
    if (beside.some((held) => sameStatement(held, value))) continue;
    // The period grows between two reads; only what the project states can disagree with the profile.
    const other =
      fact.source.label === commitDatesLabel
        ? undefined
        : beside.find((held) => disagreeingStatements(held, value));
    if (other !== undefined) {
      disagreements.push({ found: value, profile: other });
      continue;
    }
    project(fields[fact.kind], value, repositoryFactPassage(projectName, fact, checkedOn), fact);
  }
  return { subjectId, facts: planned, disagreements };
}

/** The read's Markdown source: what the project does, then the person's own part. */
export function renderRepositoryFacts(input: {
  readonly repository: string;
  readonly url: string;
  readonly commit: string;
  readonly checkedOn: string;
  readonly facts: readonly PlannedRepositoryFact[];
}): { readonly displayName: string; readonly markdown: string } {
  const { repository, url, commit, checkedOn, facts } = input;
  const section = (title: string, chosen: readonly PlannedRepositoryFact[]) =>
    chosen.length === 0
      ? []
      : [
          `## ${title}`,
          ...chosen.flatMap(({ passage, fact }) => [
            passage,
            ...(fact === undefined || fact.quote === fact.statement
              ? []
              : [`> ${line(fact.quote)} (<${fact.source.url}>)`]),
          ]),
        ];
  const own = facts.filter(({ fact }) => fact?.about === "person");
  const markdown = [
    `# Repository facts: ${repository}`,
    `Read by Redakloop from the public repository <${url}> at commit ${commit.slice(0, 12)} on ${checkedOn}. The candidate turned this reading on.`,
    ...section(
      "What the project does",
      facts.filter((entry) => !own.includes(entry)),
    ),
    ...section("The candidate's own part", own),
  ].join("\n\n");
  const slug = repository.toLowerCase().replace(/[^a-z0-9]+/gu, "-");
  return {
    displayName: `repository-${slug.slice(0, 80)}-${checkedOn}-${fnv1a64(markdown)}.md`,
    markdown: `${markdown}\n`,
  };
}
