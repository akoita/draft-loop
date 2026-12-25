import type { DraftArtifact } from "@draft-loop/schemas";
import { parseRoleDateRange } from "@draft-loop/validation";

import { holdsWords, roleWords } from "./role-header-match.js";

/*
 * One Experience section (#4066). A writer can give a job a section of its own, titled with the
 * job's name above the role line that says the same. The job then prints twice, and the app's role
 * lines and date order, which work inside one section, leave the older jobs above the newer ones.
 * Such a section's lines join the Experience section before it; its title goes, since the role line
 * holds every word of it. A section with a title of its own ("Earlier experience") stays.
 */

type Section = DraftArtifact["sections"][number];

/** Whether the section is one job: its first line is a dated role line holding the whole title. */
function isOneJob({ kind, title, blocks }: Section): boolean {
  const [header] = blocks;
  if (kind !== "experience" || header === undefined || header.type === "bullet") return false;
  const dates = header.text.slice(header.text.lastIndexOf("|") + 1);
  return (
    header.text.includes("|") &&
    parseRoleDateRange(dates.trim()) !== undefined &&
    holdsWords(header.text, roleWords(title))
  );
}

/** The draft with each section that is one job moved into the Experience section before it. */
export function withOneExperienceSection(artifact: DraftArtifact): DraftArtifact {
  const sections: Section[] = [];
  const movedTo = new Map<string, string>();
  for (const section of artifact.sections) {
    const before = sections.at(-1);
    if (before?.kind === "experience" && isOneJob(section)) {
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
