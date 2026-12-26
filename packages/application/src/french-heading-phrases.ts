/*
 * The set phrases of a job heading in French (#4169).
 *
 * The career profile is often in English, so a French CV could keep "assignment at" or
 * "Independent" in a job heading. Only these phrases change: an employer, a product and an
 * official job name stay as the sources write them. The checks that look for a job's heading
 * compare its words with the profile's, so they read the French phrase back as the English one.
 */

const assignment = /\b(on )?assignment (?:at|for|with)(?= \p{Lu})/giu;
/** A whole part of the heading: "Independent Press" is an employer and stays. */
const independentWork = /^(?:independent|self-employed)$/iu;

/** One heading, such as "Northwind, assignment at Globex | Engineer | 2015 to 2018", in French. */
export function withFrenchHeadingPhrases(heading: string): string {
  return heading
    .split(" | ")
    .map((part) =>
      independentWork.test(part.trim())
        ? "Activité indépendante"
        : part.replace(assignment, (_, on: string | undefined) =>
            on === undefined ? "mission chez" : "en mission chez",
          ),
    )
    .join(" | ");
}

/** Lower-case text without accents, with the French phrases read back as the English ones. */
export function withEnglishHeadingWords(plain: string): string {
  return plain
    .replace(/\bmission chez\b/gu, "assignment at")
    .replace(/\bactivite independante\b/gu, "independent");
}
