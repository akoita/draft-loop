import type { AgentExecution, AuthorAgent } from "@draft-loop/orchestrator";
import type { DraftArtifact } from "@draft-loop/schemas";
import { certificationExpired } from "@draft-loop/schemas/career-certifications";
import type { WorkspaceSettingsPort } from "@draft-loop/storage";

import { readCareerCertifications } from "./career-certifications.js";
import { sameWords, tellingWords } from "./certification-names.js";
import { workspaceSettings } from "./workspace-settings.js";

type OutputFinding = NonNullable<AgentExecution<unknown>["outputFindings"]>[number];
type Section = DraftArtifact["sections"][number];

/*
 * An expired certification does not read as current in a CV (#4231).
 *
 * A writer sees a certification in the profile and in the documents, and may present it without
 * noticing its end date. So every draft and revision is compared with the certifications the
 * person imported: a line about an expired one is taken out, and one the person keeps, or that
 * shares its line with others, says when it expired. Sentences outside the lists are never
 * rewritten: a warning names them instead.
 */

export const expiredCertificationLeftOutCode = "expired-certification-left-out";
export const expiredCertificationNamedCode = "expired-certification-named";

export interface ExpiredCertification {
  readonly name: string;
  readonly issuer?: string | undefined;
  /** `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. */
  readonly expiresOn: string;
  readonly keep: boolean;
}

/** The imported certifications that have expired; the profile's own later dates win. */
export async function readExpiredCertifications(
  root: string,
  settings: Pick<WorkspaceSettingsPort, "read"> = workspaceSettings(),
  now: Date = new Date(),
): Promise<readonly ExpiredCertification[]> {
  const today = now.toISOString().slice(0, 10);
  const { certifications } = await readCareerCertifications(settings, root);
  return certifications.flatMap(({ name, issuer, expiresOn, disagrees, keepExpired }) =>
    expiresOn === undefined || disagrees === true || !certificationExpired(expiresOn, today)
      ? []
      : [{ name, issuer, expiresOn, keep: keepExpired === true }],
  );
}

const labels: Readonly<Record<string, { readonly month: string; readonly year: string }>> = {
  en: { month: "expired {date}", year: "expired in {date}" },
  fr: { month: "expirée en {date}", year: "expirée en {date}" },
  de: { month: "abgelaufen im {date}", year: "abgelaufen {date}" },
  es: { month: "caducada en {date}", year: "caducada en {date}" },
  ja: { month: "{date}失効", year: "{date}年失効" },
};

/** `expired May 2022`, in the CV's language. */
export function expiredLabel(expiresOn: string, language: string): string {
  const code = language.toLowerCase().slice(0, 2);
  const known = labels[code] === undefined ? "en" : code;
  const { month, year } = labels[known] ?? { month: "expired {date}", year: "expired in {date}" };
  if (expiresOn.length === 4) return year.replace("{date}", expiresOn);
  const date = new Intl.DateTimeFormat(known, {
    year: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${expiresOn.slice(0, 7)}-01T00:00:00Z`));
  return month.replace("{date}", date);
}

/** Separators that surely stand between two entries of one line; a comma may be inside one. */
const entrySeparator = /(\s*[;•|·\n]\s*)/u;
const partSeparator = /[;•|·\n:,()]|\s[-–—]\s/gu;
const saysExpired = /\b(?:expired|expir[ée]e?|abgelaufen|caducad[ao])(?!\p{L})|失効/iu;
/** How far after a certification's name its own dates may stand. */
const datesReach = 60;

interface Part {
  readonly text: string;
  readonly end: number;
}

function partsOf(text: string): readonly Part[] {
  const parts: Part[] = [];
  let start = 0;
  for (const { index, 0: separator } of [...text.matchAll(partSeparator)]) {
    parts.push({ text: text.slice(start, index), end: index });
    start = index + separator.length;
  }
  return [...parts, { text: text.slice(start), end: text.length }];
}

/** The text with its end date after the name, or as it was when it already gives it. */
function dated(text: string, end: number, expiresOn: string, language: string): string {
  const after = text.slice(end, end + datesReach);
  if (saysExpired.test(after) || after.includes(expiresOn.slice(0, 4))) return text;
  const at = text
    .slice(0, end)
    .trimEnd()
    .replace(/[.;:,]+$/u, "").length;
  return `${text.slice(0, at)} (${expiredLabel(expiresOn, language)})${text.slice(at)}`;
}

/** The text without the certification, or with its end date; undefined when nothing is left. */
function checkedText(
  text: string,
  { name, issuer, expiresOn }: ExpiredCertification,
  language: string,
  leaveOut: boolean,
): string | undefined {
  const wanted = tellingWords(name, issuer);
  const names = (other: string) => sameWords(tellingWords(other, issuer), wanted);
  if (leaveOut) {
    const pieces = text.split(entrySeparator);
    const entries = pieces.filter((_, index) => index % 2 === 0);
    const kept = entries.filter((entry) => !names(entry));
    if (kept.length < entries.length) {
      return kept.some((entry) => tellingWords(entry, issuer).size > 0)
        ? kept.join(pieces[1] ?? "")
        : undefined;
    }
  }
  const part = partsOf(text).find((each) => names(each.text));
  if (part !== undefined) return dated(text, part.end, expiresOn, language);
  // A name with a comma or a dash in it spans several parts.
  return names(text) ? dated(text, text.length, expiresOn, language) : text;
}

const listKinds: ReadonlySet<string> = new Set(["certifications", "education", "custom"]);
const singleSpaced = (text: string) => text.toLowerCase().replace(/\s+/gu, " ");

/** The draft with its expired certifications left out or dated, and what the person should know. */
export function withExpiredCertificationsChecked(
  artifact: DraftArtifact,
  expired: readonly ExpiredCertification[],
  requiredSections: readonly string[] = [],
): { readonly artifact: DraftArtifact; readonly findings: readonly OutputFinding[] } {
  const findings: OutputFinding[] = [];
  let checked = artifact;
  for (const certification of expired) {
    const result = checkOne(checked, certification, requiredSections);
    checked = result.artifact;
    findings.push(...result.findings);
  }
  return { artifact: checked, findings };
}

function checkOne(
  artifact: DraftArtifact,
  certification: ExpiredCertification,
  requiredSections: readonly string[],
): ReturnType<typeof withExpiredCertificationsChecked> {
  const { language } = artifact;
  const label = expiredLabel(certification.expiresOn, "en");
  const findings: OutputFinding[] = [];
  /** The sections whose lines are taken out, and those whose lines only gain the end date. */
  const changed = new Map<string, "left-out" | "dated">();

  const required = ({ kind, title }: Section) =>
    requiredSections.some((name) => [kind, title.toLowerCase()].includes(name.toLowerCase()));
  const textIn = (section: Section, text: string) =>
    checkedText(text, certification, language, changed.get(section.id) === "left-out");
  const blocksOf = (section: Section) =>
    section.blocks.flatMap((block) => {
      const text = textIn(section, block.text);
      return text === undefined ? [] : [text === block.text ? block : { ...block, text }];
    });

  const sections = artifact.sections.flatMap((section): Section[] => {
    if (!listKinds.has(section.kind)) {
      const named = undatedLine(section, certification);
      if (named !== undefined) {
        findings.push({
          code: expiredCertificationNamedCode,
          category: "factuality",
          severity: "warning",
          message: `"${certification.name}" ${label}, and this line does not say so: "${named.slice(0, 80)}". Edit the line if it reads as current.`,
          sectionId: section.id,
        });
      }
      return [section];
    }
    changed.set(section.id, certification.keep ? "dated" : "left-out");
    let blocks = blocksOf(section);
    // A section the application asks for is not emptied: its line says when it expired instead.
    if (blocks.length === 0 && section.blocks.length > 0 && required(section)) {
      changed.set(section.id, "dated");
      blocks = blocksOf(section);
    }
    return blocks.length === 0 && section.blocks.length > 0 ? [] : [{ ...section, blocks }];
  });

  const sectionOf = new Map(artifact.sections.map((section) => [section.id, section]));
  const kept = new Set(sections.flatMap(({ blocks }) => blocks.map(({ id }) => id)));
  const claims = artifact.claims.flatMap((claim) => {
    const section = sectionOf.get(claim.sectionId);
    if (!kept.has(claim.blockId)) return [];
    if (section === undefined || !changed.has(section.id)) return [claim];
    const text = textIn(section, claim.text);
    return text === undefined ? [] : [text === claim.text ? claim : { ...claim, text }];
  });
  const claimIds = new Set(claims.map(({ id }) => id));

  const leftOut = artifact.sections.some(
    (section) =>
      changed.get(section.id) === "left-out" &&
      section.blocks.some(({ text }) => {
        const next = textIn(section, text);
        return next === undefined || next.length < text.length;
      }),
  );
  if (leftOut) {
    findings.unshift({
      code: expiredCertificationLeftOutCode,
      category: "factuality",
      severity: "warning",
      message: `Left out of the CV: "${certification.name}", which ${label}. To keep it with its dates, turn that on under Certifications on the Career evidence page.`,
    });
  }
  return {
    artifact: {
      ...artifact,
      sections: sections.map((section) => ({
        ...section,
        blocks: section.blocks.map((block) => ({
          ...block,
          claimIds: block.claimIds.filter((id) => claimIds.has(id)),
        })),
      })),
      claims,
      decisions: artifact.decisions.filter(
        ({ claimId }) => claimId === undefined || claimIds.has(claimId),
      ),
    },
    findings,
  };
}

/** A sentence outside the lists that names the certification without saying that it expired. */
function undatedLine(section: Section, { name, issuer }: ExpiredCertification): string | undefined {
  // One word, such as a product's name, also names what the person works with.
  if (tellingWords(name, issuer).size < 2) return undefined;
  const wanted = singleSpaced(name);
  return section.blocks.find(
    ({ text }) => singleSpaced(text).includes(wanted) && !saysExpired.test(text),
  )?.text;
}

/** The author with every draft and revision checked, whichever way it writes. */
export function withExpiredCertificationCheck(
  author: AuthorAgent,
  load: (() => Promise<readonly ExpiredCertification[]>) | undefined,
  requiredSections: readonly string[],
): AuthorAgent {
  if (load === undefined) return author;
  return {
    execute: async (request) => {
      const expired = await load();
      const execution = await author.execute(request);
      if (expired.length === 0) return execution;
      const { artifact, findings } = withExpiredCertificationsChecked(
        execution.output,
        expired,
        requiredSections,
      );
      // An empty CV is the author's failure to report, not something to hide behind this check.
      if (artifact.sections.length === 0) return execution;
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
