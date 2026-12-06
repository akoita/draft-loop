/*
 * A role's date range as people write it (#3536): "2018 to 2023", "Mar 2021 – present",
 * "janv. 2019 - déc. 2020". Shared by the role-order check (#3474) and the run's role frame,
 * so both read dates the same way. A range is only read when its start names a year and its
 * end is one year or an ongoing word; anything else is left unread, never guessed.
 */

/** A point in a range; month 0 when the text names none. */
export interface RoleDate {
  readonly year: number;
  readonly month: number;
}

export interface RoleDateRange {
  readonly start: RoleDate;
  /** `ongoing` for a role still held. */
  readonly end: RoleDate | "ongoing";
}

const ongoing =
  /^(?:present|current|now|today|ongoing|présent|actuel|aujourd'hui|heute|aktuell)$/iu;
const year = /(?:19|20)\d{2}/gu;
const months: ReadonlyMap<string, number> = new Map(
  [
    ["jan", 1],
    ["janv", 1],
    ["feb", 2],
    ["fev", 2],
    ["févr", 2],
    ["fevr", 2],
    ["mar", 3],
    ["mars", 3],
    ["apr", 4],
    ["avr", 4],
    ["may", 5],
    ["mai", 5],
    ["jun", 6],
    ["juin", 6],
    ["jul", 7],
    ["juil", 7],
    ["aug", 8],
    ["aou", 8],
    ["aoû", 8],
    ["sep", 9],
    ["sept", 9],
    ["oct", 10],
    ["nov", 11],
    ["dec", 12],
    ["déc", 12],
  ].map(([word, number]) => [word as string, number as number]),
);

function monthOf(text: string): number {
  const word = /\p{L}+/u.exec(text)?.[0]?.toLocaleLowerCase("fr");
  if (word === undefined) return 0;
  for (const length of [5, 4, 3]) {
    const month = months.get(word.slice(0, length));
    if (month !== undefined) return month;
  }
  return 0;
}

function dateOf(text: string): RoleDate | undefined {
  const years = text.match(year);
  if (years === null || years.length !== 1) return undefined;
  return { year: Number(years[0]), month: monthOf(text) };
}

/** The range in `text`, or undefined when it is not a start and an end. */
export function parseRoleDateRange(text: string): RoleDateRange | undefined {
  const range = text.split(",")[0]?.trim();
  if (range === undefined) return undefined;
  // Split on the joiner alone and trim each side: no whitespace run in the pattern (CodeQL).
  const parts = range.split(/–|—|-|\bto\b|\buntil\b|\bà\b|\bbis\b/iu);
  if (parts.length !== 2) return undefined;
  const [startText = "", endText = ""] = parts.map((part) => part.trim());
  const startYears = startText.match(year);
  if (startYears === null) return undefined;
  const start = { year: Number(startYears[0]), month: monthOf(startText) };
  if (ongoing.test(endText)) return { start, end: "ongoing" };
  const end = dateOf(endText);
  return end === undefined ? undefined : { start, end };
}

/**
 * Whether `later` is after `earlier`, or undefined when the dates cannot tell: the same year and a
 * month neither side names. An ongoing end is after every dated one.
 */
export function roleDateAfter(
  later: RoleDate | "ongoing",
  earlier: RoleDate | "ongoing",
): boolean | undefined {
  if (later === "ongoing" || earlier === "ongoing") {
    if (later === earlier) return undefined;
    return later === "ongoing";
  }
  if (later.year !== earlier.year) return later.year > earlier.year;
  if (later.month === 0 || earlier.month === 0) return undefined;
  return later.month > earlier.month;
}
