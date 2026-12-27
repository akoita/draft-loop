import type {
  CanonicalCandidateProfileFact,
  CanonicalCandidateProfileFactProvenanceReference,
} from "@draft-loop/domain";
import { fnv1a64 } from "@draft-loop/domain/fact-usage";
import {
  type CertificationFileProblem,
  type FoundCertification,
  readCertificationFile,
} from "@draft-loop/ingestion/certification-file";
import {
  type CareerCertification,
  type CareerCertificationsSettings,
  careerCertificationsSettingsSchema,
  certificationExpired,
  maximumCareerCertifications,
} from "@draft-loop/schemas/career-certifications";
import type {
  CanonicalCandidateProfileVersionRecord,
  WorkspaceSettingsPort,
} from "@draft-loop/storage";
import type { ProfileSourceReference } from "./accepted-profile-changes.js";
import {
  type CanonicalCandidateProfilePatch,
  canonicalCandidateProfileVersionStaleErrorMessage,
} from "./candidate-profile-persistence.js";
import { CliUserError } from "./cli-user-error.js";
import {
  citedKnowledgeBase,
  patchWithoutFacts,
  type RepositoryProfilePorts,
  type RepositoryReadDependencies,
} from "./repository-fact-reading.js";

/**
 * Certifications from a person's own badge files or LinkedIn list, in their career profile
 * (#4229). One import saves one source with a line per certification and one new profile version.
 * A certification the profile already names is never added a second time: it gains the dates it
 * lacks. No model is called, and nothing says that the issuer confirmed a file.
 */

const settingName = "career-certifications.json";

type ProfileRecord = CanonicalCandidateProfileVersionRecord;
type ProfileFact = CanonicalCandidateProfileFact;

export type CareerCertificationsErrorCode =
  | "no_profile"
  | "certification_not_found"
  | "too_many_certifications"
  | "source_held_back"
  | "file_pdf"
  | "file_image_without_badge"
  | "file_badge_details_elsewhere"
  | "file_badge_revoked"
  | "file_archive"
  | "file_too_many"
  | "file_unreadable";

export class CareerCertificationsError extends Error {
  override readonly name = "CareerCertificationsError";
  constructor(
    readonly code: CareerCertificationsErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const problems: Readonly<
  Record<CertificationFileProblem, readonly [CareerCertificationsErrorCode, string]>
> = {
  pdf: ["file_pdf", "Add a certificate in PDF to the documents instead."],
  "image-without-badge": ["file_image_without_badge", "This image holds no badge data."],
  "badge-details-elsewhere": [
    "file_badge_details_elsewhere",
    "This badge file only holds an address, not the certification's name.",
  ],
  "badge-revoked": ["file_badge_revoked", "The badge says its issuer withdrew it."],
  archive: ["file_archive", "Open the ZIP and choose Certifications.csv in it."],
  "too-many": ["file_too_many", "The file holds too many certifications."],
  unreadable: ["file_unreadable", "This is not a badge file or a LinkedIn certifications list."],
};

export interface CareerCertificationView extends CareerCertification {
  readonly inProfile: boolean;
  readonly expired: boolean;
}

export interface CertificationImportSummary {
  readonly added: number;
  /** Already in the profile, and given dates it lacked. */
  readonly completed: number;
  /** Already in the profile or imported before, with nothing to add. */
  readonly unchanged: number;
  /** Lines of the file without a name. */
  readonly skipped: number;
}

export interface CareerCertificationsService {
  readonly list: (root: string) => Promise<readonly CareerCertificationView[]>;
  readonly importFile: (root: string, bytes: Uint8Array) => Promise<CertificationImportSummary>;
  /** Takes one certification out of the profile, or puts it back. */
  readonly include: (root: string, id: string, included: boolean) => Promise<void>;
}

export interface CareerCertificationsDependencies {
  readonly settings: WorkspaceSettingsPort;
  readonly profile: (root: string) => RepositoryProfilePorts;
  readonly publish: RepositoryReadDependencies["publish"];
  readonly now?: () => Date;
}

const words = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[\p{M}®™©]/gu, "")
    .toLowerCase()
    .match(/[\p{L}\p{N}+#]+/gu) ?? [];
const plainWords = new Set(
  "a an and at by certificate certificates certification certifications certified course credential de en expires for from in issued of on the to until valid with jan january feb february mar march apr april may jun june jul july aug august sep sept september oct october nov november dec december".split(
    " ",
  ),
);
const yearWord = /^(?:19|20)\d{2}$/u;

/** The words that tell one certification from another: not its issuer, a date or "certified". */
function telling(text: string, issuer: string | undefined): ReadonlySet<string> {
  const left = new Set([...plainWords, ...words(issuer ?? "")]);
  return new Set(words(text).filter((word) => !left.has(word) && !yearWord.test(word)));
}

const sameWords = (one: ReadonlySet<string>, other: ReadonlySet<string>) =>
  one.size > 0 && one.size === other.size && [...one].every((word) => other.has(word));

const sameCertification = (
  one: Pick<FoundCertification, "name" | "issuer">,
  other: Pick<FoundCertification, "name" | "issuer">,
) => {
  const issuer = `${one.issuer ?? ""} ${other.issuer ?? ""}`;
  return sameWords(telling(one.name, issuer), telling(other.name, issuer));
};

/** The profile fact that names a certification, and whether it names nothing else. */
function namedBy(
  facts: readonly ProfileFact[],
  { name, issuer }: Pick<FoundCertification, "name" | "issuer">,
): { readonly fact: ProfileFact; readonly alone: boolean } | undefined {
  const wanted = telling(name, issuer);
  let among: ProfileFact | undefined;
  for (const fact of facts) {
    if (fact.category !== "certification" && fact.category !== "education") continue;
    if (sameWords(telling(fact.value, issuer), wanted)) {
      return { fact, alone: fact.category === "certification" };
    }
    const parts = fact.value.split(/[;:,()•\n]|\s[-–—]\s/u);
    if (among === undefined && parts.some((part) => sameWords(telling(part, issuer), wanted))) {
      among = fact;
    }
  }
  return among === undefined ? undefined : { fact: among, alone: false };
}

const monthNames =
  "January February March April May June July August September October November December".split(
    " ",
  );

/** `July 2025` for a day or a month, `2025` for a year. */
export function certificationDateText(date: string): string {
  const [year = "", month] = date.split("-");
  return month === undefined ? year : `${monthNames[Number(month) - 1]} ${year}`;
}

const issuedText = (date: string) => `issued ${certificationDateText(date)}`;
const untilText = (date: string) => `valid until ${certificationDateText(date)}`;

/** `Data Engineer, Example Cloud (issued July 2025, valid until July 2027)`. */
export function certificationText(entry: FoundCertification): string {
  const { name, issuer, issuedOn, expiresOn } = entry;
  const named =
    issuer === undefined || name.toLowerCase().includes(issuer.toLowerCase())
      ? name
      : `${name}, ${issuer}`;
  const dates = [
    ...(issuedOn === undefined ? [] : [issuedText(issuedOn)]),
    ...(expiresOn === undefined ? [] : [untilText(expiresOn)]),
  ];
  return dates.length === 0 ? named : `${named} (${dates.join(", ")})`;
}

const originText = { badge: "a badge file", linkedin: "a LinkedIn export" } as const;

function passage(entry: CareerCertification): string {
  const link = entry.url === undefined ? "" : ` Link: <${entry.url}>.`;
  const number = entry.credentialId === undefined ? "" : ` Credential ID: ${entry.credentialId}.`;
  return `${certificationText(entry)}. ${entry.kind === "course" ? "A course." : "A certification."}${link}${number}`;
}

function source(entries: readonly CareerCertification[], on: string) {
  const origin = originText[entries[0]?.origin ?? "badge"];
  const markdown = [
    "# Certifications",
    `Read by Redakloop on ${on} from ${origin} the candidate uploaded. The issuers were not asked to confirm them.`,
    ...entries.map((entry) => `- ${passage(entry)}`),
  ].join("\n\n");
  return {
    displayName: `certifications-${on}-${fnv1a64(markdown)}.md`,
    markdown: `${markdown}\n`,
  };
}

interface Planned {
  readonly entry: CareerCertification;
  /** Facts to add for it, without their provenance. */
  readonly facts: readonly Pick<ProfileFact, "id" | "subjectId" | "field" | "value">[];
  /** The fact the added dates belong to, which needs their subject. */
  readonly joins?: ProfileFact;
}

function plan(facts: readonly ProfileFact[], entry: CareerCertification): Planned {
  const suffix = entry.id.slice(-16);
  const { profileText: _, disagrees: __, takenOut: ___, ...kept } = entry;
  const named = namedBy(facts, entry);
  if (named === undefined) {
    const id = `fact-${entry.id}`;
    return {
      entry: { ...kept, held: "added", factIds: [id] },
      facts: [
        {
          id,
          subjectId: entry.id as unknown as NonNullable<ProfileFact["subjectId"]>,
          field: entry.kind,
          value: certificationText(entry),
        } as Planned["facts"][number],
      ],
    };
  }
  const { fact, alone } = named;
  const beside = facts.filter(
    (other) =>
      other === fact || (fact.subjectId !== undefined && other.subjectId === fact.subjectId),
  );
  const years = beside.flatMap(({ value }) => value.match(/\b(?:19|20)\d{2}\b/gu) ?? []);
  const year = entry.issuedOn?.slice(0, 4);
  const until = entry.expiresOn?.slice(0, 4);
  const known = { ...kept, profileText: fact.value };
  // With others on its line, which year is whose cannot be told.
  if (!alone) return { entry: { ...known, held: "listed", factIds: [] }, facts: [] };
  if (year !== undefined && years.length > 0 && !years.includes(year)) {
    return { entry: { ...known, held: "listed", disagrees: true, factIds: [] }, facts: [] };
  }
  const subjectId = (fact.subjectId ?? entry.id) as unknown as string;
  const dates = [
    ...(entry.issuedOn === undefined || years.length > 0
      ? []
      : [{ id: `fact-issued-${suffix}`, field: "issue date", value: issuedText(entry.issuedOn) }]),
    ...(entry.expiresOn === undefined || (until !== undefined && years.includes(until))
      ? []
      : [{ id: `fact-until-${suffix}`, field: "expiry date", value: untilText(entry.expiresOn) }]),
  ];
  return {
    entry: {
      ...known,
      held: dates.length === 0 ? "listed" : "completed",
      factIds: dates.map(({ id }) => id),
    },
    facts: dates.map((date) => ({ ...date, subjectId }) as unknown as Planned["facts"][number]),
    ...(dates.length > 0 && fact.subjectId === undefined ? { joins: fact } : {}),
  };
}

function planAll(facts: readonly ProfileFact[], entries: readonly CareerCertification[]) {
  return entries.map((entry) => plan(facts, entry));
}

export async function readCareerCertifications(
  settings: Pick<WorkspaceSettingsPort, "read">,
  root: string,
): Promise<CareerCertificationsSettings> {
  const stored = await settings.read(root, settingName);
  if (stored === undefined) return { schemaVersion: 1, certifications: [] };
  try {
    return careerCertificationsSettingsSchema.parse(JSON.parse(stored));
  } catch {
    throw new CliUserError("The certifications setting is invalid.");
  }
}

const imported = (
  found: FoundCertification,
  origin: CareerCertification["origin"],
  importedAt: string,
): CareerCertification => ({
  id: `certification-${fnv1a64([...telling(found.name, found.issuer)].sort().join(" ") || found.name)}`,
  ...found,
  origin,
  importedAt,
  held: "added",
  factIds: [],
});

const details = ({ name, issuer, issuedOn, expiresOn, url, credentialId }: FoundCertification) =>
  JSON.stringify([name, issuer, issuedOn, expiresOn, url, credentialId]);

/** The later of two dates; the more exact one when they say the same. */
const later = (one?: string, other?: string) =>
  one === undefined || (other !== undefined && other > one) ? other : one;

/** One certification from two files: the newer badge's dates, and what only one of them says. */
function merged(held: CareerCertification, found: CareerCertification): CareerCertification {
  const renewed = later(held.issuedOn, found.issuedOn) === found.issuedOn;
  const [newer, older] = renewed ? [found, held] : [held, found];
  const [now = "", before = ""] = [newer.issuedOn, older.issuedOn];
  // A renewed certification does not keep the end date and the link of the one it replaces.
  if (!now.startsWith(before) && !before.startsWith(now)) {
    return {
      ...newer,
      id: held.id,
      held: held.held,
      factIds: held.factIds,
      ...(held.takenOut === undefined ? {} : { takenOut: held.takenOut }),
    };
  }
  return { ...older, ...newer, id: held.id, held: held.held, factIds: held.factIds };
}

export function createCareerCertifications(
  dependencies: CareerCertificationsDependencies,
): CareerCertificationsService {
  const { settings, publish } = dependencies;
  const now = dependencies.now ?? (() => new Date());

  const write = async (root: string, certifications: readonly CareerCertification[]) => {
    const next = careerCertificationsSettingsSchema.parse({ schemaVersion: 1, certifications });
    await settings.write(root, settingName, `${JSON.stringify(next)}\n`);
  };

  /** Saves a profile change on the newest version, once more when the person edited it meanwhile. */
  const change = async <Result>(
    root: string,
    make: (latest: ProfileRecord) => {
      readonly result: Result;
      readonly patch?: CanonicalCandidateProfilePatch;
      readonly statements?: readonly ProfileSourceReference[];
    },
  ): Promise<Result> => {
    const profile = dependencies.profile(root);
    const attempt = async (): Promise<Result> => {
      const latest = await profile.latest();
      if (latest === undefined) throw noProfile();
      const { result, patch, statements = [] } = make(latest);
      if (patch === undefined) return result;
      const saved = await profile.save({
        profileId: latest.profile.id,
        expectedVersion: latest.profile.version,
        patch,
        statements,
        reviewed: latest.profile.status === "reviewed",
      });
      await profile.carryForward?.(latest, saved);
      return result;
    };
    try {
      return await attempt();
    } catch (error) {
      const stale =
        error instanceof Error &&
        error.message === canonicalCandidateProfileVersionStaleErrorMessage;
      if (!stale) throw error;
      return attempt();
    }
  };

  /** Adds entries to the profile next to one source holding their lines. */
  const add = async (
    root: string,
    entries: readonly CareerCertification[],
  ): Promise<readonly CareerCertification[]> => {
    if (entries.length === 0) return [];
    const latest = await dependencies.profile(root).latest();
    const knowledgeBaseId = latest === undefined ? undefined : citedKnowledgeBase(latest);
    if (latest === undefined || knowledgeBaseId === undefined) throw noProfile();
    const earlier = new Set(entries.flatMap(({ factIds }) => factIds));
    const without = (facts: readonly ProfileFact[]) =>
      facts.filter(({ id }) => !earlier.has(id as unknown as string));
    const needed = planAll(without(latest.profile.facts), entries).filter(
      ({ facts }) => facts.length > 0,
    );
    const statement =
      needed.length === 0
        ? undefined
        : await publish(
            knowledgeBaseId,
            source(
              needed.map(({ entry }) => entry),
              now().toISOString().slice(0, 10),
            ),
          );
    if (needed.length > 0 && statement === undefined) {
      throw new CareerCertificationsError(
        "source_held_back",
        "The file's text was held back by the safety check, so nothing was added.",
      );
    }
    return change(root, ({ profile }) => {
      const base = without(profile.facts);
      const planned = planAll(base, entries);
      const result = planned.map(({ entry }) => entry);
      const joined = new Map(
        planned.flatMap(({ joins, facts }) =>
          joins === undefined ? [] : [[joins.id, facts[0]?.subjectId] as const],
        ),
      );
      const added = planned.flatMap(({ entry, facts }) =>
        facts.map(
          (fact) =>
            ({
              ...fact,
              category: "certification",
              provenance: [
                {
                  ...statement,
                  kind: "candidate-provided",
                  quote: passage(entry),
                } as unknown as CanonicalCandidateProfileFactProvenanceReference,
              ],
            }) as unknown as ProfileFact,
        ),
      );
      if (added.length === 0 && base.length === profile.facts.length) return { result };
      const kept = patchWithoutFacts(
        profile,
        new Set([...earlier].filter((id) => !added.some((fact) => String(fact.id) === id))),
      );
      return {
        result,
        patch: {
          ...kept,
          facts: [
            ...base.map((fact) => {
              const subjectId = joined.get(fact.id);
              return subjectId === undefined ? fact : { ...fact, subjectId };
            }),
            ...added,
          ],
        } as CanonicalCandidateProfilePatch,
        ...(statement === undefined || added.length === 0 ? {} : { statements: [statement] }),
      };
    });
  };

  const views = (
    certifications: readonly CareerCertification[],
    latest: ProfileRecord | undefined,
  ): readonly CareerCertificationView[] => {
    const facts = latest?.profile.facts ?? [];
    const ids = new Set<string>(facts.map(({ id }) => id));
    const today = now().toISOString().slice(0, 10);
    return certifications.map((entry) => ({
      ...entry,
      // The person may also have removed or reworded it in the profile itself.
      inProfile:
        entry.held === "listed"
          ? namedBy(facts, entry) !== undefined
          : entry.factIds.some((id) => ids.has(id)),
      expired: certificationExpired(entry.expiresOn, today),
    }));
  };

  return {
    list: async (root) =>
      views(
        (await readCareerCertifications(settings, root)).certifications,
        await dependencies.profile(root).latest(),
      ),
    importFile: async (root, bytes) => {
      const read = readCertificationFile(bytes);
      if ("problem" in read) {
        const [code, message] = problems[read.problem];
        throw new CareerCertificationsError(code, message);
      }
      const { certifications } = await readCareerCertifications(settings, root);
      const latest = await dependencies.profile(root).latest();
      if (latest === undefined) throw noProfile();
      const inProfile = new Map(
        views(certifications, latest).map((entry) => [entry.id, entry.inProfile]),
      );
      const list = [...certifications];
      const changed = new Set<string>();
      const at = now().toISOString();
      for (const found of read.certifications) {
        const entry = imported(found, read.origin, at);
        const index = list.findIndex((held) => sameCertification(held, entry));
        const held = list[index];
        if (held === undefined) {
          list.push(entry);
          changed.add(entry.id);
          continue;
        }
        const next = merged(held, entry);
        // The line that named it left the profile since, so it can be added now.
        const gone = held.held === "listed" && inProfile.get(held.id) === false;
        if (details(next) === details(held) && !gone) continue;
        list[index] = next;
        // One the person took out keeps the newer dates, and stays out.
        if (gone || changed.has(held.id) || inProfile.get(held.id) === true) changed.add(held.id);
      }
      if (list.length > maximumCareerCertifications) {
        throw new CareerCertificationsError(
          "too_many_certifications",
          `At most ${maximumCareerCertifications} certifications can be kept.`,
        );
      }
      const saved = new Map(
        (
          await add(
            root,
            list.filter(({ id }) => changed.has(id)),
          )
        ).map((entry) => [entry.id, entry]),
      );
      await write(
        root,
        list.map((entry) => saved.get(entry.id) ?? entry),
      );
      const outcomes = [...saved.values()].map(({ held }) => held);
      const added = outcomes.filter((held) => held === "added").length;
      const completed = outcomes.filter((held) => held === "completed").length;
      return {
        added,
        completed,
        unchanged: read.certifications.length - added - completed,
        skipped: read.skipped,
      };
    },
    include: async (root, id, included) => {
      const { certifications } = await readCareerCertifications(settings, root);
      const held = certifications.find((entry) => entry.id === id);
      if (held === undefined) {
        throw new CareerCertificationsError("certification_not_found", "No such certification.");
      }
      // The import added nothing for a certification the profile already lists.
      if (!included && held.factIds.length === 0) return;
      let next: CareerCertification;
      if (included) {
        [next = held] = await add(root, [held]);
      } else {
        const ids = new Set(held.factIds);
        await change(root, ({ profile }) =>
          profile.facts.some((fact) => ids.has(fact.id))
            ? { result: undefined, patch: patchWithoutFacts(profile, ids) }
            : { result: undefined },
        );
        next = { ...held, factIds: [], takenOut: true };
      }
      await write(
        root,
        certifications.map((entry) => (entry === held ? next : entry)),
      );
    },
  };
}

const noProfile = () =>
  new CareerCertificationsError(
    "no_profile",
    "Build your career profile first, then import your certifications.",
  );
