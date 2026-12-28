import { factOrigin } from "@draft-loop/domain/fact-origin";
import { t } from "@lingui/core/macro";
/** Pure display helpers that turn canonical profile keys into readable review text. */
import { countedNouns } from "./counted-nouns.js";

const issueCodeLabels = (): Readonly<Record<string, string>> => ({
  "conflict-date": t`Conflicting dates`,
  "conflict-title": t`Conflicting titles`,
  "conflict-duration": t`Conflicting durations`,
  "conflict-metric": t`Conflicting metrics`,
  "conflict-value": t`Conflicting values`,
  duplicate: t`Possible duplicate`,
  omission: t`Not in your documents`,
});

const acronymPattern = /^[A-Z]{2,}$/u;

function humanizeKey(key: string): string {
  const words = key
    .replace(/([a-z\d])([A-Z])/gu, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/gu, "$1 $2")
    .replace(/[_\-\s]+/gu, " ")
    .trim()
    .split(" ")
    .filter((word) => word !== "");
  if (words.length === 0) return key;
  return words
    .map((word, index) => {
      if (acronymPattern.test(word)) return word;
      const lower = word.toLowerCase();
      return index === 0 ? `${lower.charAt(0).toUpperCase()}${lower.slice(1)}` : lower;
    })
    .join(" ");
}

/** "skillName" -> "Skill name"; keeps acronyms such as URL and GPA uppercase. */
export function humanizeProfileFieldLabel(field: string): string {
  return humanizeKey(field);
}

/** "approved-link" -> "Approved link". */
export function humanizeProfileCategory(category: string): string {
  return humanizeKey(category);
}

const categoryHeadings = (): Readonly<Record<string, string>> => ({
  identity: t`About you`,
  contact: t`Contact details`,
  role: t`Roles`,
  employer: t`Employers`,
  date: t`Dates`,
  "employment-detail": t`Pay and reasons for leaving`,
  achievement: t`Achievements`,
  project: t`Projects`,
  skill: t`Skills`,
  certification: t`Certifications`,
  education: t`Education`,
  language: t`Languages`,
  "approved-link": t`Links`,
});

/**
 * The category an omission is about, read from the message the server writes ("No role fact was
 * extracted; …"); `null` for any other issue.
 */
export function omittedCategory(issue: {
  readonly code: string;
  readonly message: string;
}): string | null {
  if (issue.code !== "omission") return null;
  return /^No ([a-z-]+) fact was extracted/u.exec(issue.message)?.[1] ?? null;
}

/** The heading of one category's facts, in the reader's language. */
export function profileCategoryHeading(category: string): string {
  return categoryHeadings()[category] ?? humanizeKey(category);
}

export function profileIssueCodeLabel(code: string): string {
  return issueCodeLabels()[code] ?? humanizeKey(code);
}

export function sourceCountLabel(count: number): string {
  return countedNouns.source(count);
}

/** What added a fact by itself, in words; undefined for a fact from documents or the person. */
export function factOriginLabel(factId: string): string | undefined {
  switch (factOrigin(factId)) {
    case "repository":
      return t`From your code repository`;
    case "note":
      return t`From a note you approved`;
    case undefined:
      return undefined;
  }
}

/** Shorten a value for inline display, appending an ellipsis when it is cut. */
export function truncateProfileText(value: string, maximumLength = 60): string {
  const characters = [...value];
  if (characters.length <= maximumLength) return value;
  return `${characters
    .slice(0, maximumLength - 1)
    .join("")
    .trimEnd()}…`;
}
