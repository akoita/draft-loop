import type {
  CanonicalCandidateProfileFact,
  CanonicalCandidateProfileFactProvenanceReference,
} from "@draft-loop/domain";
import {
  maximumCanonicalCandidateProfileProvenanceQuoteLength,
  maximumCanonicalCandidateProfileValueLength,
} from "@draft-loop/domain";
import { factIdFrom } from "@draft-loop/domain/fact-origin";
import { factUsageKey, fnv1a64, normalizedFactText } from "@draft-loop/domain/fact-usage";
import type { SourceSensitivityTier } from "@draft-loop/domain/source-sensitivity";
import {
  type WorkJournalNoteContent,
  type WorkJournalStoredNote,
  workJournalNoteOutcome,
} from "@draft-loop/schemas/work-journal";
import type { WorkspaceSettingsPort } from "@draft-loop/storage";

import type { ProfileSourceReference } from "./accepted-profile-changes.js";
import { canonicalCandidateProfileVersionStaleErrorMessage } from "./candidate-profile-persistence.js";
import { readCareerRepositories } from "./career-repositories.js";
import { disagreeingStatements, sameStatement } from "./repository-fact-extraction.js";
import type { RepositoryProfilePorts } from "./repository-fact-reading.js";
import {
  type ProfileFactText,
  projectSubject,
  type RepositoryFactDisagreement,
  repositorySubjectId,
} from "./repository-fact-source.js";
import { excludedSensitivityTiersForWorkspace } from "./sensitive-knowledge-consent.js";
import { workJournalMetricBullet, workJournalPlainText } from "./work-journal-source.js";
import { withWorkspaceSettings } from "./workspace-settings.js";

/**
 * An approved work-journal note in the career profile (#4340). Its facts join the project the
 * note is about, with no model call and without reading the documents again. For shipped work in a
 * repository Redakloop reads, the repository says what the project is made of, so the note adds
 * only the person's part and its results.
 */

export interface PlannedWorkJournalFact {
  readonly field: "name" | "contribution" | "technology" | "result";
  readonly value: string;
  /** The approved source's own words. */
  readonly quote: string;
}

export interface WorkJournalFactPlan {
  readonly subjectId: string;
  readonly facts: readonly PlannedWorkJournalFact[];
  /** Results the profile states with another figure: never added. */
  readonly disagreements: readonly RepositoryFactDisagreement[];
}

const collapsed = (text: string) => text.replace(/\s+/gu, " ").trim();

/** The note's GitHub repository as `owner/name`, from its repository field or a link. */
export function workJournalRepository(
  content: Pick<WorkJournalNoteContent, "project" | "links">,
): string | undefined {
  const named = content.project.repository?.trim();
  if (named !== undefined && /^[\w.-]+\/[\w.-]+$/u.test(named))
    return named.replace(/\.git$/iu, "");
  for (const text of [named, ...content.links.map(({ url }) => url)]) {
    const [, owner, name] =
      /(?:^|\/\/|@|\.)github\.com[/:]([\w.-]+)\/([\w.-]+)/iu.exec(text ?? "") ?? [];
    if (owner !== undefined && name !== undefined) {
      return `${owner}/${name.replace(/\.git$/iu, "")}`;
    }
  }
  return undefined;
}

/** The person's part, and the claim's limit when the work did not ship. */
function partOf(content: WorkJournalNoteContent): string {
  const outcome = workJournalNoteOutcome(content);
  const roles = content.candidate_role.join(", ");
  return outcome === "shipped" ? roles : `${roles}; ${outcome}, not shipped`;
}

/** Which facts an approved note adds to the profile as it is. */
export function planWorkJournalFacts(input: {
  readonly note: Pick<WorkJournalStoredNote, "content">;
  readonly profile: readonly ProfileFactText[];
  /** The repositories Redakloop reads, as `owner/name`. */
  readonly readRepositories?: readonly string[];
}): WorkJournalFactPlan {
  const { profile } = input;
  const { content } = input.note;
  const repository = workJournalRepository(content);
  const isPublic = content.project.visibility === "public";
  const existing = projectSubject(profile, repository, content.project.name);
  const subjectId =
    existing ??
    (repository === undefined
      ? `project-note-${fnv1a64(normalizedFactText(content.project.name))}`
      : repositorySubjectId(repository));
  const beside = profile.filter((fact) => fact.subjectId === subjectId).map(({ value }) => value);
  const everywhere = new Set(profile.map(({ value }) => normalizedFactText(value)));
  const facts: PlannedWorkJournalFact[] = [];
  const disagreements: RepositoryFactDisagreement[] = [];
  const add = (field: PlannedWorkJournalFact["field"], text: string, quote: string) => {
    const value = collapsed(text).slice(0, maximumCanonicalCandidateProfileValueLength);
    // A technology counts again for each project; anything else is said once.
    if (field !== "technology" && everywhere.has(normalizedFactText(value))) return;
    if (beside.some((held) => sameStatement(held, value))) return;
    facts.push({
      field,
      value,
      quote: quote.slice(0, maximumCanonicalCandidateProfileProvenanceQuoteLength),
    });
  };

  // A private project's name is never shared, so it stays out of the profile too.
  if (existing === undefined && isPublic) {
    add(
      "name",
      content.project.name,
      workJournalPlainText(`Project: ${content.project.name} (${content.project.visibility})`),
    );
  }
  add(
    "contribution",
    `${content.title} (${partOf(content)}): ${content.summary}`,
    workJournalPlainText(content.summary),
  );
  const read =
    repository !== undefined &&
    workJournalNoteOutcome(content) === "shipped" &&
    (input.readRepositories ?? []).some((name) => name.toLowerCase() === repository.toLowerCase());
  if (!read) {
    const held = beside.map((value) => ` ${normalizedFactText(value).replace(/[,;()]/gu, " ")} `);
    for (const technology of content.technologies) {
      if (held.some((value) => value.includes(` ${normalizedFactText(technology)} `))) continue;
      add("technology", technology, workJournalPlainText(technology));
    }
  }
  for (const metric of content.metrics) {
    const other = beside.find((held) => disagreeingStatements(held, metric.description));
    if (other !== undefined) {
      disagreements.push({ found: metric.description, profile: other });
      continue;
    }
    add("result", metric.description, workJournalMetricBullet(metric));
  }
  return { subjectId, facts, disagreements };
}

function profileFact(
  { field, value, quote }: PlannedWorkJournalFact,
  subjectId: string,
  source: ProfileSourceReference,
): CanonicalCandidateProfileFact {
  const reference = {
    ...source,
    kind: "candidate-provided",
    quote,
  } as unknown as CanonicalCandidateProfileFactProvenanceReference;
  return {
    // The subject keeps one technology apart in two projects.
    id: factIdFrom(
      "note",
      fnv1a64(`${subjectId} ${factUsageKey({ category: "project", field, value })}`),
    ),
    category: "project",
    subjectId,
    field,
    value,
    provenance: [reference],
  } as unknown as CanonicalCandidateProfileFact;
}

export type WorkJournalProfileOutcome =
  | {
      readonly status: "added";
      readonly added: number;
      readonly disagreements: WorkJournalFactPlan["disagreements"];
    }
  /** The profile already says it, or only a differing figure was left. */
  | { readonly status: "nothing-new"; readonly disagreements: WorkJournalFactPlan["disagreements"] }
  | { readonly status: "no-profile" }
  /** The person's sensitivity choice keeps the note out of the profile. */
  | { readonly status: "withheld" };

export interface WorkJournalProfileDependencies {
  readonly settings: WorkspaceSettingsPort;
  readonly profile: (root: string) => RepositoryProfilePorts;
}

export interface WorkJournalProfile {
  /** The repositories Redakloop reads under this project name, as `owner/name` (#4341). */
  readonly repositoriesRead: (root: string, project: string) => Promise<readonly string[]>;
  readonly add: (
    root: string,
    input: {
      readonly note: Pick<WorkJournalStoredNote, "content" | "project_card">;
      readonly tier: SourceSensitivityTier;
      readonly source: ProfileSourceReference;
    },
  ) => Promise<WorkJournalProfileOutcome>;
}

const comparableName = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}/]+/gu, "");

/** A repository is read once its switch and the main one are on and a first read finished. */
async function repositoriesReadIn(settings: WorkspaceSettingsPort, root: string) {
  const { enabled, repositories } = await readCareerRepositories(settings, root);
  return repositories
    .filter((entry) => enabled && entry.enabled && entry.readCommit !== undefined)
    .map(({ name }) => name);
}

export function createWorkJournalProfile({
  settings,
  profile: profileOf,
}: WorkJournalProfileDependencies): WorkJournalProfile {
  return {
    repositoriesRead: async (root, project) => {
      const asked = comparableName(project);
      return (await repositoriesReadIn(settings, root)).filter((name) =>
        [name, name.slice(name.indexOf("/") + 1)].some((known) => comparableName(known) === asked),
      );
    },
    add: async (root, { note, tier, source }) => {
      const excluded = await withWorkspaceSettings(settings, () =>
        excludedSensitivityTiersForWorkspace(root),
      );
      // The profile reaches a model, so it holds only what a reading of the note could send there.
      if (excluded.has(tier)) return { status: "withheld" };
      const profile = profileOf(root);
      const readRepositories = await repositoriesReadIn(settings, root);
      for (let attempt = 1; ; attempt += 1) {
        const latest = await profile.latest();
        if (latest === undefined) return { status: "no-profile" };
        const { subjectId, facts, disagreements } = planWorkJournalFacts({
          note,
          profile: latest.profile.facts,
          readRepositories,
        });
        if (facts.length === 0) return { status: "nothing-new", disagreements };
        try {
          const saved = await profile.save({
            profileId: latest.profile.id,
            expectedVersion: latest.profile.version,
            patch: {
              facts: [
                ...latest.profile.facts,
                ...facts.map((fact) => profileFact(fact, subjectId, source)),
              ],
            },
            statements: [source],
            reviewed: latest.profile.status === "reviewed",
          });
          await profile.carryForward?.(latest, saved);
          return { status: "added", added: facts.length, disagreements };
        } catch (error) {
          // The profile was edited meanwhile: the facts are planned once more on top.
          const stale =
            error instanceof Error &&
            error.message === canonicalCandidateProfileVersionStaleErrorMessage;
          if (!stale || attempt === 2) throw error;
        }
      }
    },
  };
}
