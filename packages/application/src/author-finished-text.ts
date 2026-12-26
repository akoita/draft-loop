import type { AuthorArtifactProposal, DraftArtifact } from "@draft-loop/schemas";

import { withFrenchHeadingPhrases } from "./french-heading-phrases.js";
import { isDatedHeader } from "./role-header-match.js";

/*
 * Slips the writer or the grounding step can leave on the page, put right by code (#4147).
 *
 * The writer's instructions quote the title "Core areas", so a CV in another language could keep
 * that English heading, which the candidate cannot edit. The career profile is often in English,
 * so a French CV could copy its dates, or the set phrases of a job heading, as they stand. And a
 * line cut down to its supported claims, or stopped early by the writer, could end on a comma.
 */

const coreAreasTitles: Readonly<Record<string, string>> = {
  fr: "Domaines de compétence",
  de: "Kernkompetenzen",
  es: "Áreas de competencia",
  ja: "主な強み",
};

/** Read back from the end: a pattern anchored there is slow on a long run of spaces. */
function withoutOpenEnd(text: string): string {
  let end = text.length;
  while (end > 0 && /[\s,;、，；]/u.test(text.charAt(end - 1))) end -= 1;
  return text.slice(0, end);
}

function sectionTitle(title: string, kind: string, language: string): string {
  if (kind !== "alignment" || title.trim().toLowerCase() !== "core areas") return title;
  return coreAreasTitles[language.toLowerCase().slice(0, 2)] ?? title;
}

const frenchMonths = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
] as const;
const monthStems = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const year = String.raw`(?:19|20)\d{2}`;
/** A month before a year, so "May" or "March" in any other place is left alone. */
const englishMonth = new RegExp(
  String.raw`\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?(?=\s+${year}\b)`,
  "gu",
);
const englishRange = new RegExp(
  String.raw`(\b${year})\s+to\s+(present\b|(?:\p{L}+\s+)?${year}\b)`,
  "giu",
);

/** The dates of a line as French writes them: "Jun 2024 to present" is "juin 2024 à présent". */
const withFrenchDates = (text: string): string =>
  text
    .replace(
      englishMonth,
      (month) => frenchMonths[monthStems.indexOf(month.slice(0, 3).toLowerCase())] ?? month,
    )
    .replace(
      englishRange,
      (_, start: string, end: string) =>
        `${start} à ${end.toLowerCase() === "present" ? "présent" : end}`,
    );

/** One line's text in the document's language: its dates, and the set phrases of a job heading. */
function localisedText(text: string, language: string, heading: boolean): string {
  if (!language.toLowerCase().startsWith("fr")) return text;
  return withFrenchDates(heading ? withFrenchHeadingPhrases(text) : text);
}

/** The draft with the job headings the app wrote from the profile in the document's language. */
export function withFinishedRoleLines(artifact: DraftArtifact, blockPrefix: string): DraftArtifact {
  const finished = (text: string) => localisedText(text, artifact.language, true);
  return {
    ...artifact,
    sections: artifact.sections.map((section) => ({
      ...section,
      blocks: section.blocks.map((block) =>
        block.id.startsWith(blockPrefix) ? { ...block, text: finished(block.text) } : block,
      ),
    })),
    claims: artifact.claims.map((claim) =>
      claim.blockId.startsWith(blockPrefix) ? { ...claim, text: finished(claim.text) } : claim,
    ),
  };
}

/**
 * The proposal with its Core areas title, dates and job headings in the document's language and
 * no line left open.
 */
export function withFinishedText(
  proposal: AuthorArtifactProposal,
  language: string,
): AuthorArtifactProposal {
  return {
    sections: proposal.sections.map((section) => ({
      ...section,
      title: sectionTitle(section.title, section.kind, language),
      blocks: section.blocks.map((block) => {
        const heading = section.kind === "experience" && isDatedHeader(block);
        const localised = (value: string) => localisedText(value, language, heading);
        const text = withoutOpenEnd(localised(block.text));
        if (text === "" || text === block.text) return block;
        return {
          ...block,
          text,
          // A claim changes with the words of its line, so it still reads inside it.
          claims: block.claims.map((claim) => {
            const own = localised(claim.text);
            const open = block.text.includes(claim.text) && !text.includes(own);
            return { ...claim, text: open ? withoutOpenEnd(own) : own };
          }),
        };
      }),
    })),
  };
}
