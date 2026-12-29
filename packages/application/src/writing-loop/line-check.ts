/*
 * Checks one CV line against the evidence and answers with reasons. It never changes the line.
 * Code settles only what it can settle in any language: figures, dates and addresses. A name or
 * a counted word it cannot place is passed on as a question, because a word that is missing from
 * English evidence may simply be French.
 */

export interface EvidencePassage {
  readonly id: string;
  readonly text: string;
  /** The passages that hold the headings above this one in its source, such as its job's. */
  readonly under?: readonly string[];
}

export interface LineReason {
  readonly kind:
    | "number"
    | "date"
    | "address"
    | "name"
    | "counted-word"
    | "no-source"
    | "place"
    | "meaning";
  /** The words of the line the reason is about. */
  readonly value: string;
  readonly message: string;
}

export interface LineCheck {
  /** Facts the evidence does not hold anywhere: the line cannot stand as written. */
  readonly refused: readonly LineReason[];
  /** What a reader has to settle; the line itself is not refused. */
  readonly questions: readonly LineReason[];
  /** Headings above the cited passages that state a part of the line, and which it does not cite. */
  readonly headings: readonly string[];
  /** Passages the line most likely forgot to cite: they state a part its sources do not. */
  readonly found: readonly string[];
}

const months = new Map(
  [
    ["jan", "janv", "january", "janvier"],
    ["feb", "fév", "févr", "february", "février"],
    ["mar", "mars", "march"],
    ["apr", "avr", "april", "avril"],
    ["may", "mai"],
    ["jun", "june", "juin"],
    ["jul", "juil", "july", "juillet"],
    ["aug", "août", "august"],
    ["sep", "sept", "september", "septembre"],
    ["oct", "october", "octobre"],
    ["nov", "november", "novembre"],
    ["dec", "déc", "december", "décembre"],
  ].flatMap((names, index) => names.map((name) => [name, index + 1] as const)),
);

const countedWords = new Map<string, number>(
  [
    ["two", "deux"],
    ["three", "trois"],
    ["four", "quatre"],
    ["five", "cinq"],
    ["six"],
    ["seven", "sept"],
    ["eight", "huit"],
    ["nine", "neuf"],
    ["ten", "dix"],
    ["eleven", "onze"],
    ["twelve", "douze"],
  ].flatMap((names, index) => names.map((name) => [name, index + 2] as const)),
);

const numberPattern =
  /(?<![\p{L}\p{N}])\d{1,3}(?:[ \u00a0\u202f,.]\d{3})+(?![\p{L}\p{N}])|\d+(?:[.,]\d+)*/gu;
const groupedPattern = /^\d{1,3}(?:[ \u00a0\u202f,.]\d{3})+$/u;
const addressPattern =
  /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}|(?:https?:\/\/)?(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|fr|eu|xyz|app|ai)(?:\/(?:[^\s|),;]*[^\s|),;.:!?'’"”»\]])?)?/giu;
const wordPattern = /\p{L}[\p{L}\p{N}]*(?:['’.+#-][\p{L}\p{N}]+)*/gu;

const plain = (text: string): string => text.normalize("NFKC").toLocaleLowerCase("en-US");
const unaccented = (text: string): string => plain(text.normalize("NFD").replace(/\p{M}/gu, ""));

/** An address as the evidence may write it: with or without its scheme and its last slash. */
const bareAddress = (address: string): string => plain(address).replace(/^https?:\/\/|\/$/gu, "");

function canonicalNumber(value: string): string {
  return groupedPattern.test(value)
    ? value.replace(/\D/gu, "")
    : value.replace(/,/gu, ".").replace(/^0+(?=\d)/u, "");
}

const numbersOf = (text: string): readonly { value: string; canonical: string }[] =>
  [...text.matchAll(numberPattern)].map(([value]) => ({
    value,
    canonical: canonicalNumber(value),
  }));

/** Month-and-year pairs, "Juin 2022" and "Jun 2022" alike. */
function monthsOf(text: string): readonly { value: string; canonical: string }[] {
  return [...text.matchAll(/(\p{L}+)\.?\s+((?:19|20)\d{2})(?!\d)/gu)].flatMap((match) => {
    const month = months.get(plain(match[1] ?? ""));
    return month === undefined ? [] : [{ value: match[0], canonical: `${match[2]}-${month}` }];
  });
}

/** Names worth a question: capitals inside a sentence, acronyms, and mixed-case product names. */
function namesOf(text: string): readonly string[] {
  const names = new Set<string>();
  for (const match of text.matchAll(wordPattern)) {
    const [word] = match;
    const before = text.slice(0, match.index).trimEnd();
    const opens = before === "" || /[.!?|:;(]$/u.test(before);
    const shaped = /^\p{Lu}{2,}|\p{Ll}\p{Lu}|\p{L}\p{N}/u.test(word);
    if (shaped || (!opens && /^\p{Lu}/u.test(word))) names.add(word);
  }
  return [...names];
}

interface EvidenceFacts {
  readonly text: string;
  readonly numbers: ReadonlySet<string>;
  readonly months: ReadonlySet<string>;
  readonly words: ReadonlySet<string>;
}

function factsOf(passages: readonly EvidencePassage[]): EvidenceFacts {
  const text = passages.map((passage) => passage.text).join("\n");
  const words = new Set((unaccented(text).match(/[\p{L}\p{N}]+/gu) ?? []) as string[]);
  const counted = [...words].flatMap((word) => {
    const count = countedWords.get(word);
    return count === undefined ? [] : [String(count)];
  });
  return {
    text: plain(text),
    numbers: new Set([...numbersOf(text).map(({ canonical }) => canonical), ...counted]),
    months: new Set(monthsOf(text).map(({ canonical }) => canonical)),
    words,
  };
}

/** More uncited passages than this is a line without a source, not one with a citation missing. */
const maximumFoundPassages = 3;

/**
 * The passage a missing citation most likely means: the closest to a cited one, among those under
 * the same closest heading, or else the only passage of the evidence that states a figure or an
 * address. Any other choice could lend one job's name or dates to a false line about another.
 */
function createPassageFinder(evidence: readonly EvidencePassage[]) {
  const position = new Map(evidence.map(({ id }, index) => [id, index]));
  const headings = new Set(evidence.flatMap(({ under = [] }) => under));
  const underHeading = new Map<string, EvidencePassage[]>();
  for (const passage of evidence) {
    const heading = passage.under?.at(-1);
    if (heading === undefined) continue;
    const group = underHeading.get(heading);
    if (group === undefined) underHeading.set(heading, [passage]);
    else group.push(passage);
  }
  const facts = new Map<string, EvidenceFacts>();
  const read = (passage: EvidencePassage): EvidenceFacts => {
    const known = facts.get(passage.id) ?? factsOf([passage]);
    facts.set(passage.id, known);
    return known;
  };
  return (
    cited: readonly EvidencePassage[],
    holds: (facts: EvidenceFacts) => boolean,
    /** Whether the fact is rare enough for its only passage to be meant, wherever it stands. */
    rare: boolean,
  ): string | undefined => {
    let closest: { readonly id: string; readonly distance: number } | undefined;
    for (const source of cited) {
      const from = position.get(source.id) ?? 0;
      for (const passage of underHeading.get(source.under?.at(-1) ?? "") ?? []) {
        const distance = Math.abs((position.get(passage.id) ?? 0) - from);
        if (closest !== undefined && closest.distance <= distance) continue;
        if (holds(read(passage))) closest = { id: passage.id, distance };
      }
    }
    if (closest !== undefined || !rare) return closest?.id;
    const holding = evidence.filter((passage) => !headings.has(passage.id) && holds(read(passage)));
    return holding.length === 1 ? holding[0]?.id : undefined;
  };
}

/** Reads the whole evidence once; the returned check is then cheap per line. */
export function createLineCheck(
  evidence: readonly EvidencePassage[],
): (line: { readonly text: string; readonly sources: readonly string[] }) => LineCheck {
  const byId = new Map(evidence.map((passage) => [passage.id, passage]));
  const everything = factsOf(evidence);
  const find = createPassageFinder(evidence);
  return ({ text, sources }) => {
    const refused: LineReason[] = [];
    const questions: LineReason[] = [];
    const passages = sources.flatMap((id) => byId.get(id) ?? []);
    const cited = factsOf(passages);
    const above = [...new Set(passages.flatMap(({ under = [] }) => under))]
      .filter((id) => !sources.includes(id))
      .flatMap((id) => byId.get(id) ?? [])
      .map((passage) => ({ id: passage.id, facts: factsOf([passage]) }));
    const headings = new Set<string>();
    const found = new Set<string>();
    if (!sources.some((id) => byId.has(id))) {
      refused.push({
        kind: "no-source",
        value: text,
        message: "The line names no passage that exists: cite the passages it was written from.",
      });
    }
    for (const id of sources.filter((source) => !byId.has(source))) {
      refused.push({ kind: "no-source", value: id, message: `"${id}" is not a passage.` });
    }
    const settle = (
      kind: LineReason["kind"],
      value: string,
      holds: (facts: EvidenceFacts) => boolean,
    ) => {
      if (holds(cited)) return;
      // The closest heading that states it.
      const heading = above.findLast(({ facts }) => holds(facts));
      if (heading !== undefined) {
        headings.add(heading.id);
        return;
      }
      if (holds(everything)) {
        const passage =
          kind === "counted-word"
            ? undefined
            : find(passages, holds, kind === "number" || kind === "address");
        if (passage !== undefined) found.add(passage);
        questions.push({
          kind,
          value,
          message: `"${value}" is in the evidence but not in the passages cited for this line.`,
        });
      } else if (kind === "name" || kind === "counted-word") {
        questions.push({ kind, value, message: `"${value}" is not a word of the evidence.` });
      } else {
        refused.push({ kind, value, message: `"${value}" is nowhere in the evidence.` });
      }
    };
    const addresses = text.match(addressPattern) ?? [];
    const rest = text.replace(addressPattern, " ");
    for (const address of addresses) {
      settle("address", address, (facts) => facts.text.includes(bareAddress(address)));
    }
    for (const { value, canonical } of monthsOf(rest)) {
      settle("date", value, (facts) => facts.months.has(canonical));
    }
    for (const { value, canonical } of numbersOf(rest)) {
      settle("number", value, (facts) => facts.numbers.has(canonical));
    }
    for (const word of rest.match(/\p{L}+/gu) ?? []) {
      const count = countedWords.get(plain(word));
      if (count === undefined) continue;
      settle("counted-word", word, (facts) => facts.numbers.has(String(count)));
    }
    for (const name of namesOf(rest)) {
      // A capitalised month belongs to its date, settled above.
      if (months.has(plain(name))) continue;
      settle("name", name, (facts) =>
        (unaccented(name).match(/[\p{L}\p{N}]+/gu) ?? []).every((part) => facts.words.has(part)),
      );
    }
    return {
      refused,
      questions,
      headings: [...headings],
      found: found.size > maximumFoundPassages ? [] : [...found],
    };
  };
}
