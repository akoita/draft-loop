import type { DraftArtifact } from "@draft-loop/schemas";

import type { SectionFact } from "./author-section-restore.js";

/*
 * The contact details a CV header lacks are added by code (#4054). A writer sometimes states a name
 * and a town only, although the reviewed profile holds the email and the phone, and a CV without
 * them cannot be answered. The line holds only what the header lacks: the first email, phone,
 * LinkedIn and GitHub profile the profile states, each cited to the candidate's own material.
 * A postal address is never added, and a detail the candidate's instructions mention is left to
 * the writer, since the words alone cannot say whether they asked to drop it.
 */

export const contactRestoredCode = "contact-details-added";
export const restoredContactBlockPrefix = "contact-added-";

interface ContactDetail {
  readonly category: "contact" | "approved-link";
  /** The whole fact value is this detail and nothing else. */
  readonly states: RegExp;
  /** Any detail of this kind in a header line. */
  readonly shown: RegExp;
  readonly instructed: RegExp;
}

const details: readonly ContactDetail[] = [
  {
    category: "contact",
    states: /^[^\s@|]+@[^\s@|]+\.[^\s@|]+$/u,
    shown: /[^\s@|]+@[^\s@|]+\.[^\s@|]+|\[Email\]/u,
    instructed: /e-?mail|courriel|contact/iu,
  },
  {
    category: "contact",
    states: /^\+?\(?\d(?:[\s().-]*\d){7,14}$/u,
    shown: /\+?\(?\d(?:[\s().-]*\d){7,14}|\[Phone\]/u,
    instructed: /phone|mobile|t[ée]l[ée]|contact/iu,
  },
  {
    category: "approved-link",
    states: /^(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[^\s/|]+\/?$/iu,
    shown: /linkedin\.com\//iu,
    instructed: /linkedin|contact/iu,
  },
  {
    // A profile, not a repository: one path segment only.
    category: "approved-link",
    states: /^(?:https?:\/\/)?(?:www\.)?github\.com\/[^\s/|]+\/?$/iu,
    shown: /github\.com\//iu,
    instructed: /github|contact/iu,
  },
];

export interface ContactRestoreResult {
  readonly artifact: DraftArtifact;
  readonly restored: boolean;
}

/** The draft with a line of the contact details its header lacks, from the profile's facts. */
export function restoreMissingContact(
  artifact: DraftArtifact,
  facts: readonly SectionFact[],
  candidateInstructions = "",
): ContactRestoreResult {
  const header = artifact.sections.find(
    ({ kind, blocks }) => kind === "header" && blocks.length > 0,
  );
  if (header === undefined) return { artifact, restored: false };
  const text = header.blocks.map((block) => block.text).join("\n");
  const missing = details.flatMap((detail): SectionFact[] => {
    if (detail.shown.test(text) || detail.instructed.test(candidateInstructions)) return [];
    const fact = facts.find(
      ({ category, value }) => category === detail.category && detail.states.test(value),
    );
    return fact === undefined ? [] : [fact];
  });
  // A profile link alone is no reason to add a line: the header can already be answered.
  if (!missing.some(({ category }) => category === "contact")) return { artifact, restored: false };
  const blockId = `${restoredContactBlockPrefix}1`;
  const line = missing.map(({ value }) => value).join(" | ");
  return {
    artifact: {
      ...artifact,
      sections: artifact.sections.map((section) =>
        section === header
          ? {
              ...section,
              blocks: [
                ...section.blocks,
                {
                  id: blockId,
                  type: "paragraph" as const,
                  text: line,
                  claimIds: [`claim-${blockId}`],
                },
              ],
            }
          : section,
      ),
      claims: [
        ...artifact.claims,
        {
          id: `claim-${blockId}`,
          text: line,
          sectionId: header.id,
          blockId,
          substantive: true,
          status: "unverified",
          evidence: missing.flatMap(({ sources }) =>
            sources.slice(0, 1).map(({ sourceId, versionId, excerpt }) => ({
              sourcePath: `career-profile/source/${sourceId}`,
              locator: `version:${versionId}`,
              excerpt,
            })),
          ),
        },
      ],
    },
    restored: true,
  };
}

/** The warning for an added contact line; it never repeats the details. */
export function contactRestoredFindings(restored: boolean) {
  if (!restored) return [];
  return [
    {
      code: contactRestoredCode,
      category: "coverage" as const,
      severity: "warning" as const,
      message:
        "The writer left contact details out of the CV header. They were added from your career profile. Check the line, and remove what you do not want to share.",
    },
  ];
}
