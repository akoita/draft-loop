/*
 * A technical name in the plural, or in the word order of a French CV (#4166).
 *
 * "REST APIs" in an English source is "API REST" in French, "MCP server" is "serveur MCP", and
 * "WebSockets" is what a source calls "WebSocket". The words must stand side by side in the
 * source, and at least one must be written as a technical name (an acronym or a mixed-case name),
 * so employers, people and places keep the stricter rules. This is lexical support, not a check
 * of meaning.
 */

/** "API", "APIs", "WebSocket": an acronym with an optional plural s, or a mixed-case name. */
const technicalWordPattern = /^(?:\p{Lu}{2,}s?|\p{Lu}\p{Ll}+\p{Lu}[\p{L}\p{N}]*)$/u;
const valueWordPattern = /^\p{Lu}[\p{L}\p{N}]*$/u;

/** The nouns a French CV puts before a technical name, with the source's English word. */
const frenchNouns: ReadonlyMap<string, string> = new Map([
  ["bibliothèque", "library"],
  ["composant", "component"],
  ["intégration", "integration"],
  ["moteur", "engine"],
  ["outil", "tool"],
  ["passerelle", "gateway"],
  ["plateforme", "platform"],
  ["serveur", "server"],
]);

/** Lower case, singular, with a known French noun in English. */
function wordKey(word: string): string {
  const singular = /\p{L}{3,}s$/u.test(word) && !/ss$/u.test(word) ? word.slice(0, -1) : word;
  const lowered = singular.toLocaleLowerCase("en-US");
  return frenchNouns.get(lowered) ?? lowered;
}

/** The source as runs of neighbouring words; "CI/CD" is one place that holds either name. */
function wordRuns(evidence: string): readonly (readonly ReadonlySet<string>[])[] {
  return evidence
    .normalize("NFKC")
    .split(/[^\p{L}\p{N}\s/'’-]+|[\r\n]+/u)
    .map((run) =>
      run
        .split(/\s+/u)
        .map((place) => new Set(place.split("/").filter(Boolean).map(wordKey)))
        .filter(({ size }) => size > 0),
    );
}

/** Whether each word finds its own place among these neighbouring places. */
function matchesPlaces(words: readonly string[], places: readonly ReadonlySet<string>[]): boolean {
  const [word, ...others] = words;
  if (word === undefined) return true;
  return places.some(
    (place, index) =>
      place.has(word) &&
      matchesPlaces(
        others,
        places.filter((_, other) => other !== index),
      ),
  );
}

/** Whether the source states this technical name in another number or word order. */
export function supportsTechnicalNameForm(evidence: string, protectedValue: string): boolean {
  const words = protectedValue.normalize("NFKC").trim().split(/\s+/u);
  if (words.length > 4 || words.some((word) => !valueWordPattern.test(word))) return false;
  if (!words.some((word) => technicalWordPattern.test(word))) return false;
  const keys = words.map(wordKey);
  return wordRuns(evidence).some((run) =>
    run.some((_, start) => {
      const places = run.slice(start, start + keys.length);
      return places.length === keys.length && matchesPlaces(keys, places);
    }),
  );
}
