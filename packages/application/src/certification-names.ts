/** Tells whether two texts name the same certification, by the words that set it apart. */

export interface NamedCertification {
  readonly name: string;
  readonly issuer?: string | undefined;
}

type Words = ReadonlySet<string>;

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
    "a an and at badge by certificate certificates certification certifications certified course credential expired expires for from in issued of on the to track tracks until valid with",
    "certifie certifiee de delivre delivree des du en et expire expiree jusqu la le obtenu obtenue par parcours pour valable valide",
    "jan january feb february mar march apr april may jun june jul july aug august sep sept september oct october nov november dec december",
    "janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre",
  ].flatMap((list) => list.split(" ")),
);
/** Words many certifications share: alone, they name none. */
const commonWords = new Set(
  "administrator architect associate developer engineer essentials expert foundation foundations fundamentals introduction practitioner professional specialist".split(
    " ",
  ),
);
const yearWord = /^(?:19|20)\d{2}$/u;
/** An exam or course code, such as `LFW211` or `AZ-900`. */
const code = /\b[A-Z]{2,5}-?\d{3,4}\b/gu;

/** `Agent Development Kit (ADK)` as `ADK`, which is how a CV often writes it. */
function shortened(text: string): string {
  return text.replace(/((?:[\p{L}\p{N}-]+\s+){2,8})\(([A-Z]{2,8})\)/gu, (whole, before, short) => {
    const spoken = String(before).trim().split(/\s+/u);
    const from = spoken.length - String(short).length;
    const initials = spoken
      .slice(Math.max(from, 0))
      .map((word) => word[0]?.toUpperCase())
      .join("");
    return from >= 0 && initials === short ? [...spoken.slice(0, from), short].join(" ") : whole;
  });
}

const codesIn = (text: string): Words =>
  new Set((text.match(code) ?? []).map((found) => found.replace("-", "")));

/** Every word but codes, dates and words such as "certified". */
function ownWords(text: string): Words {
  // `CHFA: Certified Hyperledger Fabric Administrator` starts with its own abbreviation.
  const named = shortened(text.replace(code, " ").replace(/^\s*[A-Z]{3,6}:\s/u, ""));
  return new Set(words(named).filter((word) => !plainWords.has(word) && !yearWord.test(word)));
}

const within = (some: Iterable<string>, all: Words) => [...some].every((word) => all.has(word));
const without = (some: Words, others: Words) => [...some].filter((word) => !others.has(word));

/** The words that tell one certification from another: not its issuer, a date or "certified". */
export function tellingWords(text: string, issuer: string | undefined): Words {
  return new Set(without(ownWords(text), new Set(words(issuer ?? ""))));
}

/** What keeps two certifications apart in the list, their issuers and codes included. */
export function certificationKey({ name, issuer }: NamedCertification): string {
  return [...new Set([...ownWords(name), ...words(issuer ?? ""), ...codesIn(name)])]
    .sort()
    .join(" ");
}

/** Whether a text is the certification's name, with or without its issuer, code and dates. */
export function isNameOf(
  text: string,
  { name, issuer }: NamedCertification,
  textIssuer?: string,
): boolean {
  const [codes, textCodes] = [codesIn(name), codesIn(text)];
  if (codes.size > 0 && textCodes.size > 0 && ![...codes].some((each) => textCodes.has(each))) {
    return false;
  }
  const [wanted, given] = [ownWords(name), ownWords(text)];
  const issuerWords = new Set(words(issuer ?? ""));
  const missing = without(wanted, given);
  const more = without(given, wanted);
  const shared = [...wanted].filter((word) => given.has(word));
  if (shared.length === 0 || !within(missing, issuerWords)) return false;
  // "Fundamentals" is not "dbt Fundamentals", even from dbt Labs.
  if (missing.length > 0 && within(shared, commonWords)) return false;
  return (
    within(more, issuerWords) ||
    (missing.length === 0 && within(more, new Set(words(textIssuer ?? ""))))
  );
}

export const sameCertification = (one: NamedCertification, other: NamedCertification): boolean =>
  isNameOf(other.name, one, other.issuer) || isNameOf(one.name, other, one.issuer);

/** Whether a line that holds more than this certification names it among the others. */
export function namedAmong(line: string, certification: NamedCertification): boolean {
  const { name, issuer } = certification;
  const parts = line.split(/[;:,()•\n]|\.\s|\s[-–—]\s/u);
  const candidates = [...parts, ...parts.flatMap((part) => part.split(/\s(?:and|et)\s/u))];
  const named = (wanted: string) =>
    candidates.some((part) => isNameOf(part, { name: wanted, issuer }));
  if (named(name)) return true;
  // "AI Infrastructure: Cloud TPUs, Cloud GPUs" names two that share their beginning.
  const tail = /^.+?(?::\s|\s[-–—]\s)(.+)$/u.exec(name)?.[1];
  if (tail !== undefined && within(tellingWords(name, issuer), ownWords(line)) && named(tail)) {
    return true;
  }
  // A long name is often cut before its last "and".
  const head = /^(.+)\s(?:and|et)\s/u.exec(shortened(name))?.[1];
  return head !== undefined && tellingWords(head, issuer).size >= 4 && named(head);
}
