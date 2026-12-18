import type { ArtifactEvidenceReference, DraftArtifact } from "@draft-loop/schemas";

/*
 * A chosen accomplishment from project work has no role header to go under, and a draft without
 * a Projects section had no place for it, so its finding stayed (#3946). The app writes that
 * section itself: one heading line per project when the profile names the project, then the
 * accomplishment lines in the profile's own words, each citing the candidate's sources.
 */

export const addedProjectsSectionId = "section-added-projects";

/** A project's name as the candidate's material states it, with the passages that state it. */
export interface ProjectHeading {
  readonly text: string;
  readonly evidence: readonly ArtifactEvidenceReference[];
}

/** A line for the Projects section: what the fill module knows about one chosen entry. */
export interface ProjectLine {
  readonly blockId: string;
  readonly text: string;
  readonly subjectId?: string | undefined;
  readonly project?: ProjectHeading | undefined;
  readonly evidence: readonly ArtifactEvidenceReference[];
}

/** The longest project name used as a heading; a longer value is a description, not a name. */
const maximumProjectNameLength = 80;

interface NamingFact {
  readonly subjectId: string;
  readonly category: string;
  readonly field: string;
  readonly value: string;
  readonly provenance: readonly {
    readonly sourceId: string;
    readonly versionId: string;
    readonly kind: string;
    readonly quote?: string | undefined;
  }[];
}

const isNamingFact = (fact: unknown): fact is NamingFact =>
  typeof fact === "object" &&
  fact !== null &&
  typeof (fact as NamingFact).subjectId === "string" &&
  (fact as NamingFact).category === "project" &&
  typeof (fact as NamingFact).field === "string" &&
  typeof (fact as NamingFact).value === "string" &&
  Array.isArray((fact as NamingFact).provenance);

/** The project's name from its profile facts, cited, or undefined when none names it. */
export function projectHeadingOf(
  subjectId: string,
  facts: readonly unknown[],
): ProjectHeading | undefined {
  for (const fact of facts) {
    if (!isNamingFact(fact) || fact.subjectId !== subjectId) continue;
    if (!/\b(name|title)\b/iu.test(fact.field)) continue;
    const text = fact.value.trim();
    if (text === "" || text.length > maximumProjectNameLength) continue;
    const evidence = fact.provenance
      .filter(({ kind }) => kind === "candidate-provided")
      .map(({ sourceId, versionId, quote }) => ({
        sourcePath: `career-profile/source/${sourceId}`,
        locator: `version:${versionId}`,
        excerpt: quote ?? fact.value,
      }));
    if (evidence.length > 0) return { text, evidence };
  }
  return undefined;
}

/** The section title in the draft's language: French drafts say Projets, others Projects. */
const projectsTitle = (language: string) =>
  language.toLowerCase().startsWith("fr") ? "Projets" : "Projects";

const headingId = (subjectId: string) =>
  `selection-added-project-${subjectId.replace(/[^A-Za-z0-9-]+/gu, "-")}`;

/** The draft with a Projects section after Experience holding these lines, grouped by project. */
export function withAddedProjectsSection(
  artifact: DraftArtifact,
  lines: readonly ProjectLine[],
): DraftArtifact {
  if (lines.length === 0) return artifact;
  const groups = new Map<string, ProjectLine[]>();
  for (const line of lines) {
    const key = line.subjectId ?? line.blockId;
    groups.set(key, [...(groups.get(key) ?? []), line]);
  }
  const blocks: DraftArtifact["sections"][number]["blocks"] = [];
  const claims: DraftArtifact["claims"] = [];
  const claim = (id: string, text: string, evidence: readonly ArtifactEvidenceReference[]) =>
    claims.push({
      id: `claim-${id}`,
      text,
      sectionId: addedProjectsSectionId,
      blockId: id,
      substantive: true,
      status: "unverified",
      evidence: [...evidence],
    });
  for (const group of groups.values()) {
    const first = group[0];
    if (first?.project !== undefined && first.subjectId !== undefined) {
      const id = headingId(first.subjectId);
      claim(id, first.project.text, first.project.evidence);
      blocks.push({ id, type: "paragraph", text: first.project.text, claimIds: [`claim-${id}`] });
    }
    for (const line of group) {
      claim(line.blockId, line.text, line.evidence);
      blocks.push({
        id: line.blockId,
        type: "bullet",
        text: line.text,
        claimIds: [`claim-${line.blockId}`],
      });
    }
  }
  const sections = [...artifact.sections];
  const lastExperience = sections.findLastIndex(({ kind }) => kind === "experience");
  const at = lastExperience < 0 ? sections.length : lastExperience + 1;
  sections.splice(at, 0, {
    id: addedProjectsSectionId,
    title: projectsTitle(artifact.language),
    kind: "projects",
    order: 0,
    blocks,
  });
  return {
    ...artifact,
    sections: sections.map((section, order) => ({ ...section, order })),
    claims: [...artifact.claims, ...claims],
  };
}
