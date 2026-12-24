import type { CanonicalCandidateProfileFact } from "@draft-loop/domain";
import {
  type FactUsageSettings,
  factUsageAllows,
  resolveFactUsage,
} from "@draft-loop/domain/fact-usage";
import type { DraftArtifact } from "@draft-loop/schemas";
import { extractMetricKeys } from "@draft-loop/validation";

import { requiredSectionFamily } from "./required-section-evidence.js";
import type { RoleFrameSource } from "./role-frame.js";

/*
 * A required section the writer left out is written by code (#3914). The reviewed profile states
 * the candidate's education, skills, certifications and languages, so these sections need no
 * model: each is built from the facts of its category that the candidate's own material states,
 * that the run's usage levels allow in a CV, and whose figures their sources show. Every line
 * carries an unverified claim citing those sources. A section the profile cannot fill keeps its
 * finding. Runs under the same setting as the selection fill.
 */

export const sectionRestoredCode = "required-section-added";
export const restoredSectionPrefix = "section-added-";

/** The most skills one restored Skills line lists. */
export const maximumRestoredSkills = 24;
/** The most lines one restored section holds. */
export const maximumRestoredLines = 8;

type Section = DraftArtifact["sections"][number];
type Category = CanonicalCandidateProfileFact["category"];

/** One profile fact a restored section may state, with the candidate's sources of it. */
export interface SectionFact {
  readonly id: string;
  readonly category: Category;
  readonly subjectId?: string | undefined;
  readonly value: string;
  readonly sources: readonly RoleFrameSource[];
}

const families: Readonly<
  Record<string, { readonly category: Category; readonly kind: Section["kind"] }>
> = {
  education: { category: "education", kind: "education" },
  skill: { category: "skill", kind: "skills" },
  certification: { category: "certification", kind: "certifications" },
  language: { category: "language", kind: "languages" },
};

type ProfileFact = Pick<
  CanonicalCandidateProfileFact,
  "id" | "category" | "subjectId" | "field" | "value"
> & {
  readonly provenance?:
    | readonly {
        readonly sourceId: string;
        readonly versionId: string;
        readonly kind: string;
        readonly quote?: string | undefined;
      }[]
    | undefined;
};

/** Whether the app can write this required section from the profile's section facts. */
export function isRestorableRequiredSection(required: string): boolean {
  return families[requiredSectionFamily(required) ?? ""] !== undefined;
}

const sectionCategories = new Set<Category>([
  ...Object.values(families).map(({ category }) => category),
  // The header's contact line (author-contact-restore.ts).
  "contact",
  "approved-link",
]);

/**
 * The profile facts a restored section or contact line may state: of a section category, allowed in a CV by the
 * run's usage levels, stated by the candidate's own material, with every figure shown there.
 */
export function sectionFactsOf(
  facts: readonly ProfileFact[],
  usage: FactUsageSettings,
): readonly SectionFact[] {
  return facts.flatMap((fact): SectionFact[] => {
    if (!sectionCategories.has(fact.category) || fact.value.trim() === "") return [];
    if (!factUsageAllows(resolveFactUsage(usage, fact), "cv")) return [];
    const sources = (fact.provenance ?? [])
      .filter(({ kind }) => kind === "candidate-provided")
      .map(({ sourceId, versionId, quote }) => ({
        sourceId,
        versionId,
        excerpt: quote ?? fact.value,
      }));
    if (sources.length === 0) return [];
    const shown = new Set(extractMetricKeys(sources.map(({ excerpt }) => excerpt).join("\n")));
    if (extractMetricKeys(fact.value).some((metric) => !shown.has(metric))) return [];
    return [
      {
        id: fact.id,
        category: fact.category,
        ...(fact.subjectId === undefined ? {} : { subjectId: fact.subjectId }),
        value: fact.value.trim(),
        sources,
      },
    ];
  });
}

const identity = (value: string) =>
  value.normalize("NFKC").toLocaleLowerCase("en-US").replace(/\s+/gu, "");

const sameText = (value: string) => value.normalize("NFKC").toLocaleLowerCase("en-US").trim();

function distinct(facts: readonly SectionFact[]): readonly SectionFact[] {
  const seen = new Set<string>();
  return facts.filter((fact) => {
    const key = sameText(fact.value);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

interface Line {
  readonly text: string;
  readonly facts: readonly SectionFact[];
}

/** Skills on one line, the ones the job names first, then in profile order. */
function skillsLine(facts: readonly SectionFact[], jobText: string): readonly Line[] {
  // Whole words only, so a one-letter skill is not found inside another word.
  const job = ` ${sameText(jobText).replace(/[^\p{L}\p{N}+#.]+/gu, " ")} `;
  const named = facts.filter((fact) =>
    job.includes(` ${sameText(fact.value).replace(/[^\p{L}\p{N}+#.]+/gu, " ")} `),
  );
  const chosen = [...named, ...facts.filter((fact) => !named.includes(fact))].slice(
    0,
    maximumRestoredSkills,
  );
  return [{ text: chosen.map(({ value }) => value).join(", "), facts: chosen }];
}

/** One line per subject (a degree, a certificate, a language), its facts in profile order. */
function subjectLines(facts: readonly SectionFact[]): readonly Line[] {
  const groups = new Map<string, SectionFact[]>();
  for (const fact of facts) {
    const key = fact.subjectId ?? `fact:${fact.id}`;
    groups.set(key, [...(groups.get(key) ?? []), fact]);
  }
  return [...groups.values()].slice(0, maximumRestoredLines).map((group) => ({
    text: group.map(({ value }) => value).join(", "),
    facts: group,
  }));
}

export interface SectionRestoreResult {
  readonly artifact: DraftArtifact;
  /** The required-section names added, as the output constraints spell them. */
  readonly restored: readonly string[];
}

/** The draft with each required section it lacks added from the profile's section facts. */
export function restoreMissingSections(
  artifact: DraftArtifact,
  facts: readonly SectionFact[],
  requiredSections: readonly string[],
  jobText = "",
): SectionRestoreResult {
  const sections: Section[] = [...artifact.sections];
  const claims: DraftArtifact["claims"] = [];
  const restored: string[] = [];
  for (const required of requiredSections) {
    const family = families[requiredSectionFamily(required) ?? ""];
    if (family === undefined) continue;
    const id = `${restoredSectionPrefix}${family.kind}`;
    const held = sections.some(
      (section) =>
        section.blocks.length > 0 &&
        (section.kind === family.kind ||
          section.id === id ||
          identity(section.title) === identity(required)),
    );
    if (held) continue;
    const stated = distinct(facts.filter(({ category }) => category === family.category));
    if (stated.length === 0) continue;
    const lines = family.kind === "skills" ? skillsLine(stated, jobText) : subjectLines(stated);
    const blocks = lines.map((line, index) => {
      const blockId = `${id}-${index + 1}`;
      claims.push({
        id: `claim-${blockId}`,
        text: line.text,
        sectionId: id,
        blockId,
        substantive: true,
        status: "unverified",
        // One passage per fact, so every word of the line has its source.
        evidence: line.facts.flatMap(({ sources }) =>
          sources.slice(0, 1).map(({ sourceId, versionId, excerpt }) => ({
            sourcePath: `career-profile/source/${sourceId}`,
            locator: `version:${versionId}`,
            excerpt,
          })),
        ),
      });
      return {
        id: blockId,
        type: family.kind === "skills" ? ("paragraph" as const) : ("bullet" as const),
        text: line.text,
        claimIds: [`claim-${blockId}`],
      };
    });
    // An empty section of that name gives way to the restored one.
    const kept = sections.filter(
      (section) => section.kind !== family.kind && identity(section.title) !== identity(required),
    );
    sections.splice(0, sections.length, ...kept, {
      id,
      title: required,
      kind: family.kind,
      order: Math.max(-1, ...kept.map(({ order }) => order)) + 1,
      blocks,
    });
    restored.push(required);
  }
  if (restored.length === 0) return { artifact, restored };
  const sectionIds = new Set(sections.map(({ id }) => id));
  return {
    artifact: {
      ...artifact,
      sections,
      claims: [...artifact.claims.filter(({ sectionId }) => sectionIds.has(sectionId)), ...claims],
    },
    restored,
  };
}

/** One warning naming the sections the app wrote. */
export function sectionRestoredFindings(restored: readonly string[]) {
  if (restored.length === 0) return [];
  const one = restored.length === 1;
  return [
    {
      code: sectionRestoredCode,
      category: "coverage" as const,
      severity: "warning" as const,
      message: `The writer left out ${one ? "a required section" : `${restored.length} required sections`}: ${restored.join(", ")}. ${one ? "It was" : "They were"} written from your career profile. Reword or trim ${one ? "it" : "them"} in the draft if needed.`,
    },
  ];
}
