import type { RoleDate, RoleDateRange } from "@draft-loop/validation";

import type { RoleFrameEntry } from "./role-frame.js";
import { roleNameWords, roleWords } from "./role-header-match.js";

/*
 * One job stated by several documents is one job (#4064). A candidate's CV, notes and letters each
 * name the same employment in their own words: "Northwind, 2010 to 2013" in one, the full title, the
 * client and the months in another. A less complete statement takes the words of the only complete
 * one it agrees with, so the CV shows one line for that job and work filed under either statement
 * lands there. Two statements that could be two jobs, or fit several, stay apart.
 */

/** A profile can hold a narrated sentence where the title goes ("he held the lead role…"). */
const narrated = /(?<![\p{L}\p{N}])(?:he|she|they|il|elle)(?![\p{L}\p{N}])|[.!?]\s*$/iu;
/** A conjugated verb, which a title or a company name never holds ("she became lead"). */
const conjugated =
  /(?<![\p{L}\p{N}])(?:was|were|is|are|became|becomes|had|has|held|holds|joined|worked|acted|performs|performed|était|étaient|sont|fut|devient|devenue?|occupait)(?![\p{L}\p{N}])/u;
const maximumTitleLength = 80;

/** Whether an employer or role value names something instead of telling about it. */
export const readsAsName = (value: string): boolean =>
  !narrated.test(value) && !conjugated.test(value);

/** Whether the profile's role value reads as a title; a narrated sentence is none (#3981). */
export const readsAsTitle = (role: string): boolean =>
  role.length <= maximumTitleLength && readsAsName(role);

const titleOf = ({ role }: RoleFrameEntry): string | undefined =>
  role !== undefined && readsAsTitle(role) ? role : undefined;

const within = (words: readonly string[], others: readonly string[]): boolean =>
  words.every((word) => others.includes(word));

/** The same date, a month counting only when both sides name one. */
const sameDate = (left: RoleDate | "ongoing", right: RoleDate | "ongoing"): boolean => {
  if (left === "ongoing" || right === "ongoing") return left === right;
  return (
    left.year === right.year &&
    (left.month === 0 || right.month === 0 || left.month === right.month)
  );
};

const sameDates = (left: RoleDateRange, right: RoleDateRange): boolean =>
  sameDate(left.start, right.start) && sameDate(left.end, right.end);

/** Whether `entry` says nothing about its job that `fuller` does not say, or contradicts it. */
function restates(entry: RoleFrameEntry, fuller: RoleFrameEntry): boolean {
  if (entry.range === undefined || fuller.range === undefined) return false;
  if (entry.employer === undefined || fuller.employer === undefined) return false;
  const title = titleOf(entry);
  return (
    sameDates(entry.range, fuller.range) &&
    within(roleNameWords(entry), roleNameWords(fuller)) &&
    (title === undefined || within(roleWords(title), roleWords(titleOf(fuller) ?? "")))
  );
}

const monthsNamed = ({ range }: RoleFrameEntry): number =>
  range === undefined
    ? 0
    : Number(range.start.month > 0) + Number(range.end === "ongoing" || range.end.month > 0);

/** The most complete statement first: a longer title, then a fuller employer, then months. */
const fullerFirst = (left: RoleFrameEntry, right: RoleFrameEntry): number =>
  roleWords(titleOf(right) ?? "").length - roleWords(titleOf(left) ?? "").length ||
  roleNameWords(right).length - roleNameWords(left).length ||
  monthsNamed(right) - monthsNamed(left);

/** The entries with each restatement of a job given the title, employer and dates of that job. */
export function withRestatedJobs(entries: readonly RoleFrameEntry[]): readonly RoleFrameEntry[] {
  const jobs: RoleFrameEntry[] = [];
  const jobOf = new Map<string, RoleFrameEntry>();
  for (const entry of [...entries].sort(fullerFirst)) {
    const fitting = jobs.filter((job) => restates(entry, job));
    const [job] = fitting;
    if (job !== undefined && fitting.length === 1) jobOf.set(entry.subjectId, job);
    else jobs.push(entry);
  }
  return entries.map((entry) => {
    const job = jobOf.get(entry.subjectId);
    if (job === undefined) return entry;
    const { role, employer, dates, range } = job;
    return { ...entry, role, employer, dates, range, restates: job.subjectId };
  });
}
