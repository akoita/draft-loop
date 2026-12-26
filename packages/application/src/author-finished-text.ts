import type { AuthorArtifactProposal } from "@draft-loop/schemas";

/*
 * Slips the writer or the grounding step can leave on the page, put right by code (#4147).
 *
 * The writer's instructions quote the title "Core areas", so a CV in another language could keep
 * that English heading, which the candidate cannot edit. The career profile is often in English,
 * so a French CV could copy its dates as they stand. And a line cut down to its supported claims,
 * or stopped early by the writer, could end on a comma.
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

/** The proposal with its Core areas title and dates in the document's language and no line left open. */
export function withFinishedText(
  proposal: AuthorArtifactProposal,
  language: string,
): AuthorArtifactProposal {
  const dated = language.toLowerCase().startsWith("fr") ? withFrenchDates : (text: string) => text;
  return {
    sections: proposal.sections.map((section) => ({
      ...section,
      title: sectionTitle(section.title, section.kind, language),
      blocks: section.blocks.map((block) => {
        const text = withoutOpenEnd(dated(block.text));
        if (text === "" || text === block.text) return block;
        return {
          ...block,
          text,
          // A claim changes with the words of its line, so it still reads inside it.
          claims: block.claims.map((claim) => {
            const own = dated(claim.text);
            const open = block.text.includes(claim.text) && !text.includes(own);
            return { ...claim, text: open ? withoutOpenEnd(own) : own };
          }),
        };
      }),
    })),
  };
}
