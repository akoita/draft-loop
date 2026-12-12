/*
 * What can make shared words mean something else (#3783): a negation, a missing number, or a
 * place under another role. Deterministic text rules for the presence matcher; no model call.
 */

const negators = new Set([
  "not",
  "never",
  "cannot",
  "can't",
  "couldn't",
  "didn't",
  "doesn't",
  "don't",
  "wasn't",
  "weren't",
  "won't",
  "failed",
  "jamais",
  "pas",
]);

/** How many words before the action's first word a negation still bears on it. */
const negationReach = 3;

/**
 * True when the text denies the action: a negation stands just before the first of the action's
 * words the text holds. A negation elsewhere, as in "so a run cannot exceed its budget", says
 * nothing about the action. "Not only" adds, so it does not count.
 */
export function negatesAction(text: string, actionWords: ReadonlySet<string>): boolean {
  const tokens = text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/’/gu, "'")
    .replace(/\bnot (?:only|just)\b/gu, " ")
    .split(/[^\p{L}\p{N}']+/u)
    .filter((token) => token !== "");
  const first = tokens.findIndex((token) => actionWords.has(token));
  if (first < 0) return false;
  return tokens.slice(Math.max(0, first - negationReach), first).some((t) => negators.has(t));
}

/** The numbers a text states, without thousands separators. */
export function numbersOf(text: string): ReadonlySet<string> {
  return new Set(
    (text.match(/\d+(?:[.,  ]\d{3})*(?:[.,]\d+)?/gu) ?? []).map((number) =>
      number.replace(/[.,  ](?=\d{3}(?:\D|$))/gu, ""),
    ),
  );
}

/** A role's header line as a draft writes it: a line, not a bullet, that carries a year. */
export function isRoleHeaderLine(block: {
  readonly text: string;
  readonly type?: string;
}): boolean {
  return (
    block.type !== "bullet" && block.text.length <= 160 && /\b(?:19|20)\d{2}\b/u.test(block.text)
  );
}

function wordsOf(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 4);
}

/** For each role label, the words no other role label holds. */
export function distinctiveRoleWords(
  entries: readonly { readonly role?: string }[],
): ReadonlyMap<string, ReadonlySet<string>> {
  const labels = [...new Set(entries.flatMap(({ role }) => (role ? [role] : [])))];
  const words = labels.map((label) => new Set(wordsOf(label)));
  return new Map(
    labels.map((label, index) => [
      label,
      new Set(
        [...(words[index] ?? [])].filter((word) =>
          words.every((other, otherIndex) => otherIndex === index || !other.has(word)),
        ),
      ),
    ]),
  );
}

/**
 * True when the block sits under a header line that names another role and not the entry's: the
 * header holds a word only another role's label has, and none that only the entry's has. With no
 * role, no header or no telling word, the place is not held against the block.
 */
export function underAnotherRole(
  role: string | undefined,
  header: ReadonlySet<string> | undefined,
  roleWords: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  if (!role || header === undefined) return false;
  const own = roleWords.get(role);
  if (own === undefined || [...own].some((word) => header.has(word))) return false;
  return [...roleWords].some(
    ([label, words]) => label !== role && [...words].some((word) => header.has(word)),
  );
}
