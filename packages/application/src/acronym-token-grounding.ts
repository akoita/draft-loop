import { supportsAcronymOfSourcePhrase } from "./acronym-grounding.js";

/*
 * An acronym in the source as a name of its own (#4167).
 *
 * Reading the letters anywhere in the source accepted "CI" from "social", "AI" from "maintained"
 * and "ML" from "HTML", so a skill nobody stated passed as proven. The acronym must be a word, a
 * plural, a part of a hyphenated or mixed-case name ("GPT-4o", "PostgreSQL", "MLOps"), its
 * French or English counterpart, or its spelled-out form.
 */

const acronymPattern = /^\p{Lu}{2,}$/u;

/** Acronyms that read as an everyday word in lower case, so only capitals count. */
const everydayWords = new Set(
  "am an as at be by do he if in is it me my no of on or so to up us we au ce de du en et la le ne ou sa se si un".split(
    " ",
  ),
);

/** The same thing in the other language of a French CV over English sources. */
const counterparts: ReadonlyMap<string, string> = new Map(
  (
    [
      ["AI", "IA"],
      ["GDPR", "RGPD"],
      ["HR", "RH"],
      ["EU", "UE"],
      ["VAT", "TVA"],
      ["NLP", "TAL"],
    ] as const
  ).flatMap(([english, french]) => [
    [english, french],
    [french, english],
  ]),
);

const spelledOut: ReadonlyMap<string, RegExp> = new Map([
  ["AI", /\b(?:artificial intelligence|intelligence artificielle)\b/iu],
  ["CD", /\b(?:continuous (?:delivery|deployment)|(?:livraison|déploiement) continue?)\b/iu],
  ["CI", /\b(?:continuous integration|intégration continue)\b/iu],
  ["GDPR", /\bgeneral data protection regulation\b/iu],
  ["LLM", /\b(?:large language models?|grands? modèles? de langage)\b/iu],
  ["ML", /\b(?:machine[- ]learning|apprentissage automatique)\b/iu],
  ["NLP", /\b(?:natural[- ]language processing|traitement (?:automatique )?du langage)\b/iu],
  ["RAG", /\bretrieval[- ]augmented generation\b/iu],
]);

function standsAsName(evidence: string, acronym: string): boolean {
  const word = new RegExp(`(?<![\\p{L}\\p{N}])${acronym}s?(?![\\p{L}\\p{N}])`, "u");
  if (word.test(evidence)) return true;
  if (!everydayWords.has(acronym.toLowerCase())) {
    if (new RegExp(word.source, "iu").test(evidence)) return true;
  }
  // The capitals of a mixed-case name: "SQL" in "PostgreSQL", "ML" in "MLOps", "KS" in "KS2".
  return new RegExp(
    `(?<=^|[^\\p{Lu}\\p{N}])${acronym}(?=$|[^\\p{L}]|\\p{Lu}\\p{Ll}|s(?!\\p{L}))`,
    "u",
  ).test(evidence);
}

/** Whether the value is an acronym, and if so whether the source names it; else undefined. */
export function supportsAcronymToken(
  evidence: string,
  protectedValue: string,
): boolean | undefined {
  const acronym = protectedValue.normalize("NFKC");
  if (!acronymPattern.test(acronym)) return undefined;
  const source = evidence.normalize("NFKC");
  const forms = [acronym, counterparts.get(acronym)].filter((form) => form !== undefined);
  return forms.some(
    (form) =>
      standsAsName(source, form) ||
      spelledOut.get(form)?.test(source) === true ||
      supportsAcronymOfSourcePhrase(source, form),
  );
}
