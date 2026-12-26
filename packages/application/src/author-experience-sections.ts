import type { DraftArtifact } from "@draft-loop/schemas";
import { parseRoleDateRange } from "@draft-loop/validation";

import { profileEvidence } from "./author-role-restore.js";
import type { RoleFrameEntry } from "./role-frame.js";
import { holdsWords, roleNameWords, roleWords } from "./role-header-match.js";

/*
 * One Experience section (#4066). A writer can give a job a section of its own, titled with the
 * job's name above the role line that says the same. The job then prints twice, and the app's role
 * lines and date order, which work inside one section, leave the older jobs above the newer ones.
 * Such a section's lines join the Experience section before it; its title goes, since the role line
 * holds every word of it. A section with a title of its own ("Earlier experience") stays.
 *
 * The title can also be the only place that names the employer, above a line with the job's title
 * and dates (#4114). When it names an employer of the reviewed profile, the name moves into the line.
 */

type Section = DraftArtifact["sections"][number];

/** The dated role line an Experience section opens with, if it opens with one. */
function openingRoleLine({ kind, blocks }: Section): Section["blocks"][number] | undefined {
  const [header] = blocks;
  if (kind !== "experience" || header === undefined || header.type === "bullet") return undefined;
  const dates = header.text.slice(header.text.lastIndexOf("|") + 1);
  return header.text.includes("|") && parseRoleDateRange(dates.trim()) !== undefined
    ? header
    : undefined;
}

/** Whether the section is one job: its first line is a dated role line holding the whole title. */
function isOneJob(section: Section): boolean {
  const header = openingRoleLine(section);
  return header !== undefined && holdsWords(header.text, roleWords(section.title));
}

/**
 * The profile's job whose employer only the section's title names. Every other word of the title
 * must be in the role line or the job's own title, so a heading that says more keeps its place.
 */
function jobNamedByTitle(
  section: Section,
  roles: readonly RoleFrameEntry[],
): RoleFrameEntry | undefined {
  const header = openingRoleLine(section);
  if (header === undefined || isOneJob(section)) return undefined;
  return roles.find((role) => {
    if (role.employer === undefined || (role.sources?.length ?? 0) === 0) return false;
    const known = `${role.employer} ${role.role ?? ""} ${header.text}`;
    return (
      holdsWords(section.title, roleNameWords(role)) && holdsWords(known, roleWords(section.title))
    );
  });
}

/** The draft with each employer that only a section's title names written into its role line. */
function withEmployersInRoleLines(
  artifact: DraftArtifact,
  roles: readonly RoleFrameEntry[],
): DraftArtifact {
  const claims: DraftArtifact["claims"] = [];
  const sections = artifact.sections.map((section, index) => {
    if (artifact.sections[index - 1]?.kind !== "experience") return section;
    const role = jobNamedByTitle(section, roles);
    const [header, ...rest] = section.blocks;
    if (role === undefined || header === undefined) return section;
    const id = `claim-employer-${header.id}`;
    claims.push({
      id,
      text: section.title,
      sectionId: section.id,
      blockId: header.id,
      substantive: true,
      status: "unverified",
      evidence: profileEvidence(role),
    });
    const named = {
      ...header,
      text: `${section.title} | ${header.text}`,
      claimIds: [id, ...header.claimIds],
    };
    return { ...section, blocks: [named, ...rest] };
  });
  return claims.length === 0
    ? artifact
    : { ...artifact, sections, claims: [...artifact.claims, ...claims] };
}

/** The draft with each section that `joins` the one before it moved into that section. */
function withJoinedSections(
  artifact: DraftArtifact,
  joins: (before: Section, section: Section) => boolean,
): DraftArtifact {
  const sections: Section[] = [];
  const movedTo = new Map<string, string>();
  for (const section of artifact.sections) {
    const before = sections.at(-1);
    if (before !== undefined && joins(before, section)) {
      sections[sections.length - 1] = {
        ...before,
        blocks: [...before.blocks, ...section.blocks],
      };
      movedTo.set(section.id, before.id);
    } else sections.push(section);
  }
  if (movedTo.size === 0) return artifact;
  return {
    ...artifact,
    sections,
    claims: artifact.claims.map((claim) => {
      const sectionId = movedTo.get(claim.sectionId ?? "");
      return sectionId === undefined ? claim : { ...claim, sectionId };
    }),
  };
}

/** The draft with each section that is one job moved into the Experience section before it. */
export const withOneExperienceSection = (
  artifact: DraftArtifact,
  roles: readonly RoleFrameEntry[] = [],
): DraftArtifact =>
  withJoinedSections(
    withEmployersInRoleLines(artifact, roles),
    (before, section) => before.kind === "experience" && isOneJob(section),
  );

const spaced = (title: string) =>
  title.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();

/** The draft without a heading that repeats the one just before it, such as one per job (#4091). */
export const withoutRepeatedHeadings = (artifact: DraftArtifact): DraftArtifact =>
  withJoinedSections(
    artifact,
    (before, section) =>
      before.kind === section.kind && spaced(before.title) === spaced(section.title),
  );
