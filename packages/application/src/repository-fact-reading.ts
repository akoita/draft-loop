import type {
  CanonicalCandidateProfileFact,
  CanonicalCandidateProfileFactProvenanceReference,
} from "@draft-loop/domain";
import { factIdFrom } from "@draft-loop/domain/fact-origin";
import { factUsageKey } from "@draft-loop/domain/fact-usage";
import {
  GithubReadError,
  type GithubReader,
  type RepositoryMaterial,
} from "@draft-loop/ingestion/github-repository";
import { CallCostBudgetError } from "@draft-loop/orchestrator";
import {
  type CareerRepositoriesSettings,
  type CareerRepository,
  type CareerRepositoryProgress,
  type CareerRepositoryRead,
  type CareerRepositoryReadOutcome,
  careerRepositoryMonthlyCapUsd,
  careerRepositoryReadCapUsd,
  careerRepositoryReadingVersion,
} from "@draft-loop/schemas/career-repositories";
import type {
  CanonicalCandidateProfileVersionRecord,
  WorkspaceSettingsPort,
} from "@draft-loop/storage";
import type { ProfileSourceReference } from "./accepted-profile-changes.js";
import {
  type CanonicalCandidateProfilePatch,
  canonicalCandidateProfileVersionStaleErrorMessage,
} from "./candidate-profile-persistence.js";
import { readCareerRepositories, writeCareerRepositories } from "./career-repositories.js";
import {
  type CheckedRepositoryFacts,
  commitDatesLabel,
  workPeriodFacts,
} from "./repository-fact-extraction.js";
import {
  type PlannedRepositoryFact,
  planRepositoryFacts,
  type RepositoryFactPlan,
  renderRepositoryFacts,
} from "./repository-fact-source.js";
import { updatedRepositoryFacts } from "./repository-fact-updates.js";

/**
 * Reading one repository into the career profile, and taking its facts out again (#4201). A read
 * makes at most one model call, and none for a repository without a new commit. What it finds is
 * saved as one source and one new profile version that only adds facts: nothing the profile says
 * is changed, except the working period an earlier read of the same repository added, which the new
 * one replaces. A later read takes only what came after the one before, unless the reading itself
 * got better since: then it reads everything again and replaces the facts it added. The monthly
 * spend is saved right after the call, before anything else can fail.
 */

type ProfileRecord = CanonicalCandidateProfileVersionRecord;

/** The profile a workspace's repositories are read into: the one that changed last. */
export function currentCareerProfile(
  versions: readonly ProfileRecord[],
): ProfileRecord | undefined {
  return versions.reduce<ProfileRecord | undefined>((newest, record) => {
    if (newest === undefined) return record;
    const later =
      record.profile.id === newest.profile.id
        ? record.profile.version > newest.profile.version
        : record.profile.updatedAt > newest.profile.updatedAt;
    return later ? record : newest;
  }, undefined);
}

export interface RepositoryProfilePorts {
  readonly latest: () => Promise<ProfileRecord | undefined>;
  readonly save: (input: {
    readonly profileId: string;
    readonly expectedVersion: number;
    readonly patch: CanonicalCandidateProfilePatch;
    readonly statements: readonly ProfileSourceReference[];
    readonly reviewed: boolean;
  }) => Promise<ProfileRecord>;
  /** Brings what was built from the profile along to its new version. */
  readonly carryForward?: (before: ProfileRecord, after: ProfileRecord) => Promise<void>;
}

export interface RepositoryReadDependencies {
  readonly settings: WorkspaceSettingsPort;
  readonly reader: Pick<GithubReader, "head" | "read">;
  readonly profile: RepositoryProfilePorts;
  /** Saves the read's source next to the profile's evidence; undefined when it was held back. */
  readonly publish: (
    knowledgeBaseId: string,
    source: { readonly displayName: string; readonly markdown: string },
  ) => Promise<ProfileSourceReference | undefined>;
  /** One capped call; `costUsd` is what the provider billed, also when the answer was unusable. */
  readonly extract: (
    material: RepositoryMaterial,
    known: readonly string[],
    capUsd: number,
    onPart?: (part: number, parts: number) => Promise<void>,
  ) => Promise<CheckedRepositoryFacts & { readonly costUsd: number }>;
  readonly failedCostUsd: (error: unknown) => number;
  /** A reason not to call a model now, such as a pause or a missing consent. */
  readonly refusal?: () => Promise<"consent-required" | "paused" | undefined>;
  readonly now?: () => Date;
  readonly onError?: (error: unknown) => void;
}

export interface RepositoryReadResult {
  readonly outcome: CareerRepositoryReadOutcome | "off";
  readonly added: number;
  readonly costUsd: number;
  readonly refused?: CheckedRepositoryFacts["refused"];
}

const same = (left: string, right: string) => left.toLowerCase() === right.toLowerCase();

/** The knowledge base the profile cites most, which the read's source joins. */
export function citedKnowledgeBase(record: ProfileRecord): string | undefined {
  const counts = new Map<string, number>();
  for (const { provenance } of record.profile.facts) {
    for (const { knowledgeBaseId } of provenance) {
      counts.set(knowledgeBaseId, (counts.get(knowledgeBaseId) ?? 0) + 1);
    }
  }
  return [...counts].sort((left, right) => right[1] - left[1])[0]?.[0];
}

/** How the first readings counted commits; such a line leaves the profile at the next read. */
const commitCount = /^Made [\d,]+(?: of [\d,]+)? commits\b/u;
const workPeriod = /^Worked on it (?:in|from) \p{L}+ \d{4}\b/u;

/** The working period an earlier read added, while the profile still holds it. */
const heldPeriod = (record: ProfileRecord, keys: readonly string[] = []) =>
  record.profile.facts.find(
    (fact) =>
      fact.category === "project" &&
      workPeriod.test(fact.value) &&
      keys.includes(factUsageKey(fact)),
  );

/** The name an earlier read gave this repository's project, while the profile holds it. */
const knownName = (record: ProfileRecord, keys: readonly string[] = []): string | undefined =>
  record.profile.facts.find(
    (fact) =>
      fact.category === "project" && fact.field === "name" && keys.includes(factUsageKey(fact)),
  )?.value;

/** What a workspace's reads cost in a month. */
export const spentIn = ({ spend }: CareerRepositoriesSettings, month: string) =>
  spend?.month === month ? spend.usd : 0;

class SourceHeldBackError extends Error {
  override readonly name = "SourceHeldBackError";
}

export async function readRepositoryIntoProfile(
  dependencies: RepositoryReadDependencies,
  root: string,
  name: string,
): Promise<RepositoryReadResult> {
  const { settings, reader, profile } = dependencies;
  const now = dependencies.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const month = startedAt.slice(0, 7);
  const start = await readCareerRepositories(settings, root);
  const entry = start.repositories.find((candidate) => same(candidate.name, name));
  if (entry === undefined || !start.enabled || !entry.enabled) {
    return { outcome: "off", added: 0, costUsd: 0 };
  }

  /** Changes only this repository's part of the list, as it is now. */
  const record = async (
    change: (held: CareerRepository) => CareerRepository,
    rest: (current: CareerRepositoriesSettings) => Partial<CareerRepositoriesSettings> = () => ({}),
  ) => {
    const current = await readCareerRepositories(settings, root);
    await writeCareerRepositories(settings, root, {
      ...current,
      ...rest(current),
      repositories: current.repositories.map((held) =>
        same(held.name, entry.name) ? change(held) : held,
      ),
    });
  };
  /** Says where the read is, unless the person turned the repository off meanwhile. */
  const progress = (step: Omit<CareerRepositoryProgress, "at">) =>
    record((held) =>
      held.requestedAt === undefined
        ? held
        : { ...held, reading: { at: now().toISOString(), ...step } },
    );
  const finish = async (
    outcome: CareerRepositoryReadOutcome,
    detail: Omit<CareerRepositoryRead, "at" | "outcome"> = {},
    added: readonly PlannedRepositoryFact[] = [],
    replaced: ReadonlySet<string> = new Set(),
    wholly = true,
  ) => {
    const lastRead: CareerRepositoryRead = { at: now().toISOString(), outcome, ...detail };
    const complete = outcome === "added" || outcome === "nothing-new";
    await record(({ requestedAt: _, reading: __, newWorkAt, ...held }) => ({
      ...held,
      lastRead,
      // New work stays announced until a read has taken it in.
      ...(newWorkAt === undefined || complete || outcome === "unchanged" ? {} : { newWorkAt }),
      ...(complete && detail.commit !== undefined
        ? {
            readCommit: detail.commit,
            readAt: startedAt,
            ...(wholly ? { readingVersion: careerRepositoryReadingVersion } : {}),
          }
        : {}),
      ...(added.length === 0
        ? {}
        : {
            factKeys: [
              ...new Set([
                ...(held.factKeys ?? []).filter((key) => !replaced.has(key)),
                ...added.map((fact) => fact.key),
              ]),
            ],
          }),
    }));
  };
  const ended = async (outcome: CareerRepositoryReadOutcome, costUsd = 0) => {
    await finish(outcome);
    return { outcome, added: 0, costUsd };
  };

  let countKeys: ReadonlySet<string> = new Set();
  /** Takes out the commit count an older reading added, which costs nothing. */
  const withoutCommitCount = async (latest: ProfileRecord): Promise<ProfileRecord> => {
    const counts = latest.profile.facts.filter(
      (fact) =>
        fact.category === "project" &&
        commitCount.test(fact.value) &&
        entry.factKeys?.includes(factUsageKey(fact)),
    );
    if (counts.length === 0) return latest;
    const saved = await profile.save({
      profileId: latest.profile.id,
      expectedVersion: latest.profile.version,
      patch: patchWithoutFacts(latest.profile, new Set(counts.map(({ id }) => id))),
      statements: [],
      reviewed: latest.profile.status === "reviewed",
    });
    await profile.carryForward?.(latest, saved);
    const keys = new Set(counts.map(factUsageKey));
    countKeys = keys;
    await record((held) => ({
      ...held,
      factKeys: (held.factKeys ?? []).filter((key) => !keys.has(key)),
    }));
    return saved;
  };

  let costUsd = 0;
  const spend = async (usd: number) => {
    costUsd += usd;
    if (usd > 0) {
      await record(
        (held) => held,
        (current) => ({ spend: { month, usd: spentIn(current, month) + usd } }),
      );
    }
  };
  try {
    const refusal = await dependencies.refusal?.();
    if (refusal !== undefined) return await ended(refusal);
    await progress({ step: "fetching" });
    const latest = await profile.latest();
    const before = latest === undefined ? undefined : await withoutCommitCount(latest);
    const knowledgeBaseId = before === undefined ? undefined : citedKnowledgeBase(before);
    if (before === undefined || knowledgeBaseId === undefined) return await ended("no-profile");
    const head = await reader.head(entry.name);
    const again =
      entry.readCommit !== undefined && entry.readingVersion !== careerRepositoryReadingVersion;
    if (entry.readCommit === head.commit && !again) return await ended("unchanged");
    const remaining = careerRepositoryMonthlyCapUsd - spentIn(start, month);
    if (remaining <= 0) return await ended("month-limit");
    const login =
      start.logins.find((own) => same(own, entry.name.split("/")[0] ?? "")) ?? start.logins[0];
    const since =
      again || entry.readCommit === undefined || entry.readAt === undefined
        ? undefined
        : { commit: entry.readCommit, at: entry.readAt };
    const material = await reader.read(entry.name, {
      ...(login === undefined ? {} : { login }),
      ...(since === undefined ? {} : { since }),
    });
    if (material.repository.fork && entry.origin !== "person") return await ended("fork");
    if (!entry.yours && material.contribution === undefined) return await ended("no-contribution");

    // A fact that left the profile was removed or corrected by the person: it stays gone.
    const held = new Map(before.profile.facts.map((fact) => [factUsageKey(fact), fact.value]));
    const gone = (entry.factKeys ?? []).filter((key) => !held.has(key) && !countKeys.has(key));
    if (gone.length > 0) {
      await record(
        (repository) => ({
          ...repository,
          factKeys: (repository.factKeys ?? []).filter((key) => !gone.includes(key)),
        }),
        (current) => ({ removed: [...new Set([...(current.removed ?? []), ...gone])] }),
      );
    }
    const removed = new Set([...(start.removed ?? []), ...gone]);

    let found: CheckedRepositoryFacts;
    try {
      const answer = await dependencies.extract(
        material,
        again ? [] : (entry.factKeys ?? []).flatMap((key) => held.get(key) ?? []),
        Math.min(careerRepositoryReadCapUsd, remaining),
        (part, parts) => progress({ step: "finding", part, parts }),
      );
      found = answer;
      await spend(answer.costUsd);
    } catch (error) {
      if (error instanceof CallCostBudgetError) {
        return await ended(remaining < careerRepositoryReadCapUsd ? "month-limit" : "too-large");
      }
      await spend(dependencies.failedCostUsd(error));
      throw error;
    }
    const checkedOn = now().toISOString().slice(0, 10);
    const facts = [
      ...found.facts,
      ...workPeriodFacts(material.contribution, material.repository.url),
      // In someone else's project, only the person's own part belongs in their profile.
    ].filter((fact) => entry.yours || fact.about === "person");
    const first = entry.readCommit === undefined;
    // A reading the cap cut short adds what it found, and never takes the place of a whole one.
    const wholly = !again || found.partial !== true;
    const replaces = again && wholly && found.facts.length > 0;
    const dated = facts.some(({ source }) => source.label === commitDatesLabel);
    /** The facts of earlier reads this one takes the place of; the project keeps its name. */
    const outdated = (latest: ProfileRecord): ReadonlySet<CanonicalCandidateProfileFact> => {
      const period = dated ? heldPeriod(latest, entry.factKeys) : undefined;
      return new Set([
        ...(period === undefined ? [] : [period]),
        ...(replaces
          ? latest.profile.facts.filter(
              (fact) =>
                fact.category === "project" &&
                fact.field !== "name" &&
                !workPeriod.test(fact.value) &&
                entry.factKeys?.includes(factUsageKey(fact)),
            )
          : []),
      ]);
    };
    /** What to add to the profile, and the earlier facts it takes the place of. */
    const planFor = (
      latest: ProfileRecord,
    ): RepositoryFactPlan & { readonly old: ReadonlySet<CanonicalCandidateProfileFact> } => {
      const keepsPeriod =
        first || countKeys.size > 0 || heldPeriod(latest, entry.factKeys) !== undefined;
      const replacing = outdated(latest);
      const updated = updatedRepositoryFacts(
        found.facts,
        latest.profile.facts.filter(
          (fact) =>
            fact.category === "project" &&
            !replacing.has(fact) &&
            !workPeriod.test(fact.value) &&
            entry.factKeys?.includes(factUsageKey(fact)),
        ),
      );
      const planWithout = (old: ReadonlySet<CanonicalCandidateProfileFact>) => ({
        ...planRepositoryFacts({
          repository: material.repository.name,
          // A later read may not see the page that names the project.
          projectName: knownName(latest, entry.factKeys) ?? found.projectName,
          // A period the person removed or reworded stays as they left it.
          facts: facts.filter(({ source }) => keepsPeriod || source.label !== commitDatesLabel),
          profile: latest.profile.facts.filter((fact) => !old.has(fact)),
          removed,
          checkedOn,
        }),
        old,
      });
      let planned = planWithout(new Set([...replacing, ...updated.keys()]));
      // An earlier fact goes only when the one that updates it comes in.
      const taken = new Set(planned.facts.map(({ fact }) => fact));
      const lost = [...updated].filter(([, next]) => !taken.has(next)).map(([held]) => held);
      if (lost.length > 0) {
        planned = planWithout(new Set([...planned.old].filter((held) => !lost.includes(held))));
      }
      // A period that only grew is no news by itself: the profile stays at its version.
      const news = planned.facts.some(
        ({ fact }) => fact !== undefined && (first || fact.source.label !== commitDatesLabel),
      );
      return news ? planned : { ...planned, facts: [] };
    };
    const detail = (plan: RepositoryFactPlan) => ({
      commit: material.repository.commit,
      documents: material.documents.filter(({ kind }) => kind !== "pull-request").length,
      pullRequests: material.documents.filter(({ kind }) => kind === "pull-request").length,
      leftOut: material.leftOut,
      added: plan.facts.length,
      ...(plan.disagreements.length === 0
        ? {}
        : { disagreements: plan.disagreements.slice(0, 10) }),
    });
    const plan = planFor(before);
    if (!plan.facts.some(({ fact }) => fact !== undefined)) {
      await finish("nothing-new", detail({ ...plan, facts: [] }), [], new Set(), wholly);
      return { outcome: "nothing-new", added: 0, costUsd, refused: found.refused };
    }
    await progress({ step: "saving" });
    const statement = await dependencies.publish(
      knowledgeBaseId,
      renderRepositoryFacts({
        repository: material.repository.name,
        url: material.repository.url,
        commit: material.repository.commit,
        checkedOn,
        facts: plan.facts,
      }),
    );
    if (statement === undefined) throw new SourceHeldBackError("The read's source was held back.");
    let replaced: ReadonlySet<string> = new Set();
    const save = async (latest: ProfileRecord) => {
      const fresh = latest === before ? plan : planFor(latest);
      if (fresh.facts.length === 0) return fresh;
      const { old } = fresh;
      replaced = new Set([...old].map(factUsageKey));
      const kept = patchWithoutFacts(latest.profile, new Set([...old].map(({ id }) => id)));
      const saved = await profile.save({
        profileId: latest.profile.id,
        expectedVersion: latest.profile.version,
        patch: {
          ...kept,
          facts: [
            ...(kept.facts ?? []),
            ...fresh.facts.map((fact) => profileFact(fact, fresh.subjectId, statement)),
          ],
        },
        statements: [statement],
        reviewed: latest.profile.status === "reviewed",
      });
      await profile.carryForward?.(latest, saved);
      return fresh;
    };
    const saved = await save(before).catch(async (error: unknown) => {
      // The profile was edited while the model read: the additions are planned again on top.
      const stale =
        error instanceof Error &&
        error.message === canonicalCandidateProfileVersionStaleErrorMessage;
      const latest = stale ? await profile.latest() : undefined;
      if (latest === undefined) throw error;
      return save(latest);
    });
    const outcome = saved.facts.length === 0 ? "nothing-new" : "added";
    await finish(outcome, detail(saved), saved.facts, replaced, wholly);
    return { outcome, added: saved.facts.length, costUsd, refused: found.refused };
  } catch (error) {
    if (error instanceof GithubReadError) {
      const outcomes = {
        "not-found": "not-found",
        "rate-limited": "github-busy",
        unavailable: "github-unavailable",
      } as const;
      return ended(outcomes[error.code], costUsd);
    }
    dependencies.onError?.(error);
    // Recorded, not thrown: a retry by the queue would pay for the same call again.
    return ended("failed", costUsd);
  }
}

function profileFact(
  { key, field, value, passage }: PlannedRepositoryFact,
  subjectId: string,
  statement: ProfileSourceReference,
): CanonicalCandidateProfileFact {
  const reference = {
    ...statement,
    kind: "candidate-provided",
    quote: passage,
  } as unknown as CanonicalCandidateProfileFactProvenanceReference;
  return {
    id: factIdFrom("repository", key.slice(-16)),
    category: "project",
    subjectId,
    field,
    value,
    provenance: [reference],
  } as unknown as CanonicalCandidateProfileFact;
}

/** The profile without some facts, which its issues stop naming too. */
export function patchWithoutFacts(
  profile: Pick<ProfileRecord["profile"], "facts" | "issues">,
  ids: ReadonlySet<string>,
): CanonicalCandidateProfilePatch {
  return {
    facts: profile.facts.filter(({ id }) => !ids.has(id)),
    ...(profile.issues.some((issue) => issue.factIds.some((id) => ids.has(id)))
      ? {
          issues: profile.issues.map((issue) => ({
            ...issue,
            factIds: issue.factIds.filter((id) => !ids.has(id)),
          })),
        }
      : {}),
  } as unknown as CanonicalCandidateProfilePatch;
}

/** Reads every repository a read was asked for, one after the other. */
export async function readRequestedRepositories(
  dependencies: RepositoryReadDependencies,
  root: string,
  onRead: (name: string, result: RepositoryReadResult) => void = () => undefined,
): Promise<number> {
  const done = new Set<string>();
  for (;;) {
    // Asked again each time: the person may turn one off, or ask for another, meanwhile.
    const { enabled, repositories } = await readCareerRepositories(dependencies.settings, root);
    const next = repositories.find(
      (entry) =>
        enabled &&
        entry.enabled &&
        entry.requestedAt !== undefined &&
        !done.has(`${entry.name} ${entry.requestedAt}`),
    );
    if (next === undefined) return done.size;
    done.add(`${next.name} ${next.requestedAt}`);
    onRead(next.name, await readRepositoryIntoProfile(dependencies, root, next.name));
  }
}

/**
 * Takes every fact a repository's reads added out of the profile and remembers them, so no later
 * read adds them again. A project name stays while the profile says anything else about that
 * project. Resolves to how many facts left.
 */
export async function removeRepositoryFacts(
  dependencies: Pick<RepositoryReadDependencies, "settings" | "profile">,
  root: string,
  name: string,
): Promise<number> {
  const { settings, profile } = dependencies;
  const start = await readCareerRepositories(settings, root);
  const entry = start.repositories.find((candidate) => same(candidate.name, name));
  const keys = new Set(entry?.factKeys);
  if (entry === undefined || keys.size === 0) return 0;
  const latest = await profile.latest();
  let retired: readonly CanonicalCandidateProfileFact[] = [];
  // A name may be written again with a later fact; every other fact stays out for good.
  let names: ReadonlySet<string> = new Set();
  if (latest !== undefined) {
    const added = latest.profile.facts.filter((fact) => keys.has(factUsageKey(fact)));
    names = new Set(added.filter(({ field }) => field === "name").map(factUsageKey));
    const others = latest.profile.facts.filter((fact) => !added.includes(fact));
    retired = added.filter(
      (fact) =>
        fact.field !== "name" || !others.some(({ subjectId }) => subjectId === fact.subjectId),
    );
    if (retired.length > 0) {
      const ids = new Set<string>(retired.map(({ id }) => id));
      const saved = await profile.save({
        profileId: latest.profile.id,
        expectedVersion: latest.profile.version,
        patch: patchWithoutFacts(latest.profile, ids),
        statements: [],
        reviewed: latest.profile.status === "reviewed",
      });
      await profile.carryForward?.(latest, saved);
    }
  }
  const current = await readCareerRepositories(settings, root);
  await writeCareerRepositories(settings, root, {
    ...current,
    removed: [
      ...new Set([...(current.removed ?? []), ...[...keys].filter((key) => !names.has(key))]),
    ],
    repositories: current.repositories.map((held) =>
      same(held.name, name) ? { ...held, factKeys: [] } : held,
    ),
  });
  return retired.length;
}
