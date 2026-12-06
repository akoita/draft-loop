/*
 * Experience lists roles newest first (#3474). A role header ends with a " | <date range>"
 * segment, the form the author writes and the layout right-aligns (rendering's role-header.ts
 * reads the same form). Each dated role is compared with the dated role before it by end date,
 * an ongoing role being the newest: a role that ended later than the one above it is out of
 * order. Undated headers are skipped, and a comparison that needs a month neither side gives
 * is skipped, so the check never guesses an order.
 */

import type { DraftArtifact } from "@draft-loop/schemas";

export interface RoleOrderIssue {
  readonly code: "experience-out-of-order";
  readonly message: string;
  readonly sectionId: string;
  readonly blockId: string;
}

const roleSeparator = " | ";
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

/** A role's end: `Infinity` for an ongoing role; month 0 when the text names none. */
interface RoleEnd {
  readonly year: number;
  readonly month: number;
}

function monthOf(text: string): number {
  const word = /\p{L}+/u.exec(text)?.[0]?.toLocaleLowerCase("fr");
  if (word === undefined) return 0;
  for (const length of [5, 4, 3]) {
    const month = months.get(word.slice(0, length));
    if (month !== undefined) return month;
  }
  return 0;
}

/** The end of a " | <range>" date segment, or undefined when the segment is not a range. */
export function roleEnd(header: string): RoleEnd | undefined {
  const index = header.lastIndexOf(roleSeparator);
  if (index <= 0) return undefined;
  const range = header
    .slice(index + roleSeparator.length)
    .split(",")[0]
    ?.trim();
  if (range === undefined) return undefined;
  // Split on the joiner alone and trim each side: no whitespace run in the pattern (CodeQL).
  const parts = range.split(/–|—|-|\bto\b|\buntil\b|\bà\b|\bbis\b/iu);
  if (parts.length !== 2) return undefined;
  const [startText = "", endText = ""] = parts.map((part) => part.trim());
  if (startText.match(year) === null) return undefined;
  if (ongoing.test(endText.trim())) return { year: Number.POSITIVE_INFINITY, month: 0 };
  const endYears = endText.match(year);
  if (endYears === null || endYears.length !== 1) return undefined;
  return { year: Number(endYears[0]), month: monthOf(endText) };
}

/** Whether `later` ended after `earlier`, or undefined when the dates cannot tell. */
function endedAfter(later: RoleEnd, earlier: RoleEnd): boolean | undefined {
  if (later.year !== earlier.year) return later.year > earlier.year;
  if (later.month === 0 || earlier.month === 0) return undefined;
  return later.month > earlier.month;
}

export function findRoleOrderIssues(artifact: Pick<DraftArtifact, "sections">): RoleOrderIssue[] {
  const issues: RoleOrderIssue[] = [];
  for (const section of artifact.sections) {
    if (section.kind !== "experience") continue;
    let previous: { readonly end: RoleEnd } | undefined;
    for (const block of section.blocks) {
      if (block.type === "bullet") continue;
      const end = roleEnd(block.text);
      if (end === undefined) continue;
      if (previous !== undefined && endedAfter(end, previous.end) === true) {
        issues.push({
          code: "experience-out-of-order",
          message:
            "Experience is not newest first: this role ended after the role listed above it. List roles by end date, the most recent first.",
          sectionId: section.id,
          blockId: block.id,
        });
      }
      previous = { end };
    }
  }
  return issues;
}
