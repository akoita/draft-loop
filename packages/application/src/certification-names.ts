/** Tells whether two texts name the same certification, by the words that set it apart. */

const words = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[\p{M}®™©]/gu, "")
    // `07/2025` is a date, while the 2 of "Level 2" tells one certification from another.
    .replace(/\b\d{1,2}[/.](?=(?:19|20)\d{2}\b)/gu, " ")
    .toLowerCase()
    .match(/[\p{L}\p{N}+#]+/gu) ?? [];
const plainWords = new Set(
  [
    "a an and at by certificate certificates certification certifications certified course credential expired expires for from in issued of on the to until valid with",
    "certifie certifiee de delivre delivree des du en et expire expiree jusqu la le obtenu obtenue par pour valable valide",
    "jan january feb february mar march apr april may jun june jul july aug august sep sept september oct october nov november dec december",
    "janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre",
  ].flatMap((list) => list.split(" ")),
);
const yearWord = /^(?:19|20)\d{2}$/u;

/** The words that tell one certification from another: not its issuer, a date or "certified". */
export function tellingWords(text: string, issuer: string | undefined): ReadonlySet<string> {
  const left = new Set([...plainWords, ...words(issuer ?? "")]);
  return new Set(words(text).filter((word) => !left.has(word) && !yearWord.test(word)));
}

export const sameWords = (one: ReadonlySet<string>, other: ReadonlySet<string>) =>
  one.size > 0 && one.size === other.size && [...one].every((word) => other.has(word));
