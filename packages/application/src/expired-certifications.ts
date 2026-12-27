import { type FactUsageSettings, resolveFactUsage } from "@draft-loop/domain/fact-usage";
import type { AgentExecution, AuthorAgent } from "@draft-loop/orchestrator";
import type { DraftArtifact } from "@draft-loop/schemas";
import {
  type CareerCertification,
  certificationExpired,
} from "@draft-loop/schemas/career-certifications";
import type { WorkspaceSettingsPort } from "@draft-loop/storage";

import { certificationText, readCareerCertifications } from "./career-certifications.js";
import { sameWords, tellingWords } from "./certification-names.js";
import { readFactUsage } from "./fact-usage.js";
import { workspaceSettings } from "./workspace-settings.js";

type OutputFinding = NonNullable<AgentExecution<unknown>["outputFindings"]>[number];
type Section = DraftArtifact["sections"][number];

/*
 * An expired certification stays in a CV and says that it has expired (#4231, #4246).
 *
 * Having earned it is an accomplishment, and its value today is the employer's to judge. So every
 * draft and revision is compared with the certifications the person imported: a line that names
 * an expired one gives when it was issued and when it expired, and a warning asks for one the
 * draft does not mention. Sentences outside the lists are never rewritten: a warning names them.
 */

export const expiredCertificationNamedCode = "expired-certification-named";
export const expiredCertificationMissingCode = "expired-certification-missing";

export interface ExpiredCertification {
  readonly name: string;
  readonly issuer?: string | undefined;
  /** `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, like the end date. */
  readonly issuedOn?: string | undefined;
  readonly expiresOn: string;
  /** Whether a CV should mention it: not a course, nor one the person holds back. */
  readonly expected: boolean;
}

function expectedInCv(entry: CareerCertification, usage: FactUsageSettings): boolean {
  if (entry.kind === "course" || entry.takenOut === true) return false;
  const value = entry.profileText ?? certificationText(entry);
  return resolveFactUsage(usage, { category: "certification", field: entry.kind, value }) === "cv";
}

/** The imported certifications that have expired; the profile's own later dates win. */
export async function readExpiredCertifications(
  root: string,
  settings: WorkspaceSettingsPort = workspaceSettings(),
  now: Date = new Date(),
): Promise<readonly ExpiredCertification[]> {
  const today = now.toISOString().slice(0, 10);
  const { certifications } = await readCareerCertifications(settings, root);
  const expired = certifications.filter(
    ({ expiresOn, disagrees }) => disagrees !== true && certificationExpired(expiresOn, today),
  );
  if (expired.length === 0) return [];
  const usage = await readFactUsage(root, settings);
  return expired.flatMap((entry) =>
    entry.expiresOn === undefined
      ? []
      : [
          {
            name: entry.name,
            issuer: entry.issuer,
            issuedOn: entry.issuedOn,
            expiresOn: entry.expiresOn,
            expected: expectedInCv(entry, usage),
          },
        ],
  );
}

interface DateWords {
  /** Before a month and year, then before a year alone. */
  readonly issued: readonly [string, string];
  readonly expired: readonly [string, string];
}
const english: DateWords = { issued: ["issued ", "issued "], expired: ["expired ", "expired "] };
const translated: Readonly<Record<string, DateWords>> = {
  fr: { issued: ["obtenue en ", "obtenue en "], expired: ["expirée en ", "expirée en "] },
  de: { issued: ["ausgestellt im ", "ausgestellt "], expired: ["abgelaufen im ", "abgelaufen "] },
  es: { issued: ["obtenida en ", "obtenida en "], expired: ["caducada en ", "caducada en "] },
};

/** `issued May 2019` or `expired May 2022`, in the CV's language, in English when unknown. */
function dateLabel(which: keyof DateWords, date: string, language: string): string {
  const code = language.toLowerCase().slice(0, 2);
  const [beforeMonth, beforeYear] = (translated[code] ?? english)[which];
  if (date.length === 4) return `${beforeYear}${date}`;
  const written = new Intl.DateTimeFormat(translated[code] === undefined ? "en" : code, {
    year: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${date.slice(0, 7)}-01T00:00:00Z`));
  return `${beforeMonth}${written}`;
}

export const expiredLabel = (expiresOn: string, language: string): string =>
  dateLabel("expired", expiresOn, language);

const partSeparator = /[;•|·\n:,()]|\s[-–—]\s/gu;
const saysExpired = /\b(?:expired|expir[ée]e?|abgelaufen|caducad[ao])(?!\p{L})/iu;
/** "valid until May 2022" reads as current to a hurried reader once the date has passed. */
const stillValid =
  /\b(?:valid (?:until|through|to)|valable jusqu['’](?:en|à|au)|valide jusqu['’](?:en|à|au))\s+(?=(?:\p{L}+\s+)?(?<year>(?:19|20)\d{2})\b)/iu;
/** How far after a certification's name its own dates may stand. */
const datesReach = 80;

/** Where each part of a line that could be a certification's name ends. */
function partsOf(text: string): readonly { readonly text: string; readonly end: number }[] {
  const parts: { text: string; end: number }[] = [];
  let start = 0;
  for (const { index, 0: separator } of text.matchAll(partSeparator)) {
    parts.push({ text: text.slice(start, index), end: index });
    start = index + separator.length;
  }
  return [...parts, { text: text.slice(start), end: text.length }];
}

/** The text with the certification's dates after its name, unless it already gives them. */
function dated(
  text: string,
  end: number,
  { issuedOn, expiresOn }: ExpiredCertification,
  language: string,
): string {
  const after = text.slice(end, end + datesReach);
  const issuedYear = issuedOn?.slice(0, 4);
  const expiredYear = expiresOn.slice(0, 4);
  if (saysExpired.test(after)) return text;
  const valid = stillValid.exec(after);
  if (valid?.groups?.year === expiredYear) {
    const [word] = (translated[language.toLowerCase().slice(0, 2)] ?? english).expired;
    const at = end + valid.index;
    return `${text.slice(0, at)}${word}${text.slice(at + valid[0].length)}`;
  }
  // "2019 – 2022" says it all; one year alone may be the issue date.
  if (issuedYear !== expiredYear && after.includes(expiredYear)) return text;
  const dates = [
    ...(issuedOn === undefined || (issuedYear !== undefined && after.includes(issuedYear))
      ? []
      : [dateLabel("issued", issuedOn, language)]),
    expiredLabel(expiresOn, language),
  ];
  // "(2019)" right after the name becomes "(2019, expired May 2022)".
  const given = /^\s*\([^()]*\d{4}(?=\))/u.exec(text.slice(text.slice(0, end).trimEnd().length));
  if (given !== null) {
    const inside = text.slice(0, end).trimEnd().length + given[0].length;
    return `${text.slice(0, inside)}, ${dates.join(", ")}${text.slice(inside)}`;
  }
  const at = text
    .slice(0, end)
    .trimEnd()
    .replace(/[.;:,]+$/u, "").length;
  return `${text.slice(0, at)} (${dates.join(", ")})${text.slice(at)}`;
}

function datedText(text: string, certification: ExpiredCertification, language: string): string {
  const { name, issuer } = certification;
  const wanted = tellingWords(name, issuer);
  const names = (other: string) => sameWords(tellingWords(other, issuer), wanted);
  const part = partsOf(text).find((each) => names(each.text));
  if (part !== undefined) return dated(text, part.end, certification, language);
  // A name with a comma or a dash in it spans several parts.
  return names(text) ? dated(text, text.length, certification, language) : text;
}

const listKinds: ReadonlySet<string> = new Set(["certifications", "education", "custom"]);
const singleSpaced = (text: string) => text.toLowerCase().replace(/\s+/gu, " ");

/** A sentence outside the lists that names the certification without saying that it expired. */
function undatedLine(section: Section, { name, issuer }: ExpiredCertification): string | undefined {
  // One word, such as a product's name, also names what the person works with.
  if (tellingWords(name, issuer).size < 2) return undefined;
  const wanted = singleSpaced(name);
  return section.blocks.find(
    ({ text }) => singleSpaced(text).includes(wanted) && !saysExpired.test(text),
  )?.text;
}

function mentioned(artifact: DraftArtifact, { name, issuer }: ExpiredCertification): boolean {
  const wanted = [...tellingWords(name, issuer)];
  return artifact.sections.some(({ blocks }) =>
    blocks.some(({ text }) => {
      const words = tellingWords(text, undefined);
      return wanted.every((word) => words.has(word));
    }),
  );
}

/** The draft with its expired certifications dated, and what the person should know. */
export function withExpiredCertificationsDated(
  artifact: DraftArtifact,
  expired: readonly ExpiredCertification[],
): { readonly artifact: DraftArtifact; readonly findings: readonly OutputFinding[] } {
  const findings: OutputFinding[] = [];
  const kinds = new Map(artifact.sections.map(({ id, kind }) => [id, kind]));
  const datedIn = (sectionId: string, text: string) =>
    listKinds.has(kinds.get(sectionId) ?? "")
      ? expired.reduce((next, each) => datedText(next, each, artifact.language), text)
      : text;
  for (const certification of expired) {
    const label = expiredLabel(certification.expiresOn, "en");
    if (certification.expected && !mentioned(artifact, certification)) {
      findings.push({
        code: expiredCertificationMissingCode,
        category: "quality",
        severity: "warning",
        message: `The CV does not mention "${certification.name}", which ${label}. Having earned it still counts: add it to the certifications with its dates.`,
      });
    }
    for (const section of artifact.sections) {
      if (listKinds.has(section.kind)) continue;
      const line = undatedLine(section, certification);
      if (line === undefined) continue;
      findings.push({
        code: expiredCertificationNamedCode,
        category: "factuality",
        severity: "warning",
        message: `"${certification.name}" ${label}, and this line does not say so: "${line.slice(0, 80)}". Edit the line if it reads as current.`,
        sectionId: section.id,
      });
    }
  }
  return {
    artifact: {
      ...artifact,
      sections: artifact.sections.map((section) => ({
        ...section,
        blocks: section.blocks.map((block) => ({
          ...block,
          text: datedIn(section.id, block.text),
        })),
      })),
      claims: artifact.claims.map((claim) => ({
        ...claim,
        text: datedIn(claim.sectionId, claim.text),
      })),
    },
    findings,
  };
}

/** The author with every draft and revision checked, whichever way it writes. */
export function withExpiredCertificationCheck(
  author: AuthorAgent,
  load: (() => Promise<readonly ExpiredCertification[]>) | undefined,
): AuthorAgent {
  if (load === undefined) return author;
  return {
    execute: async (request) => {
      const expired = await load();
      const execution = await author.execute(request);
      if (expired.length === 0) return execution;
      const { artifact, findings } = withExpiredCertificationsDated(execution.output, expired);
      return {
        ...execution,
        output: artifact,
        ...(findings.length === 0
          ? {}
          : { outputFindings: [...(execution.outputFindings ?? []), ...findings] }),
      };
    },
  };
}
