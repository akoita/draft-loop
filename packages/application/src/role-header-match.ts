import type { DraftArtifact } from "@draft-loop/schemas";

import { withEnglishHeadingWords } from "./french-heading-phrases.js";
import type { RoleFrameEntry } from "./role-frame.js";

/*
 * Which line of Experience is a role's header, and where that role ends (#4000). The role
 * restore, the presence check and the selection fill all read it here, so they agree on what
 * belongs to which job.
 *
 * A role is found by its employer's words, else its title's. Two jobs at one employer are told
 * apart by their years, then by their title: a header that fits the other job better is never
 * taken for this one, and when nothing tells them apart the role has no header here.
 */

export interface NamedRole extends Pick<RoleFrameEntry, "role" | "employer" | "range"> {
  readonly subjectId?: string | undefined;
}

type Block = Pick<DraftArtifact["sections"][number]["blocks"][number], "text"> & {
  readonly type?: string;
};

const legalSuffixes = new Set([
  "sa",
  "sas",
  "sasu",
  "sarl",
  "inc",
  "ltd",
  "llc",
  "gmbh",
  "corp",
  "plc",
  "ag",
  "bv",
  "co",
]);

export function roleWords(text: string): string[] {
  const plain = text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  return withEnglishHeadingWords(plain).match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** The words that name a role: its employer's, else its title's; empty when it has neither. */
export function roleNameWords(role: NamedRole): readonly string[] {
  const all = roleWords(role.employer ?? role.role ?? "");
  const kept = all.filter((word) => !legalSuffixes.has(word));
  return kept.length === 0 ? all : kept;
}

export const holdsWords = (text: string, wanted: readonly string[]): boolean => {
  if (wanted.length === 0) return false;
  const held = new Set(roleWords(text));
  return wanted.every((word) => held.has(word));
};

/** The longest line read as a header; a longer one is a paragraph about the role. */
const maximumHeaderLength = 160;
const ongoing = /(?<!\p{L})(?:present|current|now|today|ongoing|présent|actuel|aujourd)/iu;

const isHeaderShaped = (block: Block): boolean =>
  block.type !== "bullet" &&
  block.text.length <= maximumHeaderLength &&
  !/[.!?]\s*$/u.test(block.text);

interface Years {
  readonly start: number;
  readonly end: number;
}

/** The years a header states: its first and last, open-ended when it says so. */
function yearsOf(text: string): Years | undefined {
  const years = (text.match(/(?<!\d)(?:19|20)\d{2}(?!\d)/gu) ?? []).map(Number);
  const start = years[0];
  if (start === undefined) return undefined;
  return { start, end: ongoing.test(text) ? Number.POSITIVE_INFINITY : (years.at(-1) ?? start) };
}

const roleYears = ({ range }: NamedRole): Years | undefined =>
  range === undefined
    ? undefined
    : {
        start: range.start.year,
        end: range.end === "ongoing" ? Number.POSITIVE_INFINITY : range.end.year,
      };

const sameYears = (left: Years | undefined, right: Years | undefined): boolean =>
  left !== undefined && right !== undefined && left.start === right.start && left.end === right.end;

/** Whether a line opens a job: short, not a bullet or a sentence, and it states a year. */
export const isDatedHeader = (block: Block): boolean =>
  isHeaderShaped(block) && yearsOf(block.text) !== undefined;

/** The one job a header names, or undefined when it names none or cannot tell two apart. */
export function roleOfHeader<Role extends NamedRole>(
  text: string,
  roles: readonly Role[],
): Role | undefined {
  const named = roles.filter(
    (role) => roleHeaderIndex([{ text, type: "paragraph" }], role, roles) === 0,
  );
  return named.length === 1 ? named[0] : undefined;
}

/** The other known roles at the same employer. */
function siblingsOf(role: NamedRole, roles: readonly NamedRole[]): readonly NamedRole[] {
  if (role.employer === undefined) return [];
  const own = roleNameWords(role).join(" ");
  return roles.filter(
    (other) =>
      other !== role &&
      other.employer !== undefined &&
      (role.subjectId === undefined || other.subjectId !== role.subjectId) &&
      roleNameWords(other).join(" ") === own &&
      // The same title is another job only when both say when it was held.
      (other.role !== role.role ||
        (role.range !== undefined &&
          other.range !== undefined &&
          !sameYears(roleYears(other), roleYears(role)))),
  );
}

/** How well a header fits a role at its employer: its years first, then its title. */
function fit(text: string, role: NamedRole): number {
  const title = roleWords(role.role ?? "");
  // A longer title held whole is the closer one: "Senior Engineer" over "Engineer".
  const byTitle = holdsWords(text, title) ? 1 + Math.min(title.length, 90) / 100 : 0;
  return (sameYears(yearsOf(text), roleYears(role)) ? 2 : 0) + byTitle;
}

/** A header whose years span this role and match no single job: jobs written as one. */
function spansRole(text: string, role: NamedRole, siblings: readonly NamedRole[]): boolean {
  const years = yearsOf(text);
  const own = roleYears(role);
  if (years === undefined || own === undefined) return false;
  if (years.start > own.start || years.end < own.end) return false;
  return !siblings.some((sibling) => sameYears(years, roleYears(sibling)));
}

const namesOtherEmployer = (text: string, role: NamedRole, roles: readonly NamedRole[]) => {
  const own = roleNameWords(role).join(" ");
  return roles.some((other) => {
    const wanted = roleNameWords(other);
    return other.employer !== undefined && wanted.join(" ") !== own && holdsWords(text, wanted);
  });
};

/**
 * The index of the line that opens `role` in an Experience section, or undefined when the
 * section does not hold it, or cannot tell it from another job at the same employer.
 */
export function roleHeaderIndex(
  blocks: readonly Block[],
  role: NamedRole,
  roles: readonly NamedRole[],
): number | undefined {
  const wanted = roleNameWords(role);
  const named = blocks.flatMap((block, index) =>
    block.type !== "bullet" && holdsWords(block.text, wanted) ? [index] : [],
  );
  const textAt = (index: number) => blocks[index]?.text ?? "";
  const siblings = siblingsOf(role, roles);
  if (siblings.length === 0) {
    return named.find((index) => isHeaderShaped(blocks[index] as Block)) ?? named[0];
  }
  // An employer written once, with one dated line per job under it, names each job by that line.
  const slots = new Set(named);
  let within = false;
  blocks.forEach((block, index) => {
    if (named.includes(index)) within = true;
    else if (block.type !== "bullet" && namesOtherEmployer(block.text, role, roles)) within = false;
    else if (within && isHeaderShaped(block) && yearsOf(block.text) !== undefined) slots.add(index);
  });
  const spanning = [...slots].find((index) => spansRole(textAt(index), role, siblings));
  if (slots.size === 1 && [...slots].every((index) => yearsOf(textAt(index)) === undefined)) {
    const only = [...slots][0] as number;
    const own = fit(textAt(only), role);
    return siblings.some((sibling) => fit(textAt(only), sibling) > own) ? undefined : only;
  }
  const fitting = [...slots]
    .map((index) => ({ index, own: fit(textAt(index), role) }))
    .filter(
      ({ index, own }) => own > 0 && !siblings.some((sibling) => fit(textAt(index), sibling) > own),
    )
    .sort((left, right) => right.own - left.own);
  const [best, next] = fitting;
  if (best !== undefined && best.own !== next?.own) return best.index;
  return best === undefined ? spanning : undefined;
}

/** The index of the role's last line: its header, then every line up to the next role. */
export function roleLastIndex(
  blocks: readonly Block[],
  header: number,
  role: NamedRole,
  roles: readonly NamedRole[],
): number {
  let last = header;
  let bullets = 0;
  let dated = yearsOf(blocks[header]?.text ?? "") !== undefined;
  for (let index = header + 1; index < blocks.length; index += 1) {
    const block = blocks[index] as Block;
    if (block.type === "bullet") bullets += 1;
    else {
      // A paragraph right under the header introduces the role; one after a bullet opens the next.
      if (bullets > 0) break;
      if (isHeaderShaped(block)) {
        if (namesOtherEmployer(block.text, role, roles)) break;
        if (yearsOf(block.text) !== undefined) {
          // The title and dates of a role often stand on the line under its employer.
          if (dated || index !== header + 1) break;
          dated = true;
        }
      }
    }
    last = index;
  }
  return last;
}
