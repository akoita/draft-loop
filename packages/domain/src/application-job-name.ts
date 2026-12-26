import { applicationNameMaxLength } from "./application.js";

/** Contract words a job title carries that say nothing about the role. */
const contractWord = /^(?:cdi|cdd|permanent|full[- ]?time|temps[- ]plein)$/iu;

/** Gender notes such as H/F, F/M/X or m/w/d. */
const genderNote = /^[hfmwdxn](?: ?\/ ?[hfmwdxn]){1,3}$/iu;

const flat = (text: string | undefined): string => text?.replace(/\s+/gu, " ").trim() ?? "";

/** True when a part of a title only names the contract, a gender note or the job's own place. */
function saysNothingOfTheRole(part: string, places: ReadonlySet<string>): boolean {
  const text = part.trim();
  if (text === "") return true;
  if (contractWord.test(text) || genderNote.test(text) || places.has(text.toLowerCase())) {
    return true;
  }
  const words = text.split(" ");
  return (
    words.length > 1 &&
    words.some((word) => contractWord.test(word)) &&
    words.every(
      (word) => contractWord.test(word) || genderNote.test(word) || places.has(word.toLowerCase()),
    )
  );
}

/**
 * The role itself, from a job ad's title: "CDI - Data Engineer (H/F) - Lyon" gives
 * "Data Engineer" for a job in Lyon. A place the ad does not name as the job's own stays, and so
 * does a title that would be left empty.
 */
export function roleWithoutContract(role: string, location?: string): string {
  const title = flat(role);
  const places = new Set(
    flat(location)
      .split(",")
      .map((place) => place.trim().toLowerCase())
      .filter((place) => place !== ""),
  );
  // `flat` leaves single spaces only, so the patterns below need no repeated space.
  const parts = title
    .replace(/ ?[([]([^()[\]]*)[)\]]/gu, (whole, inside: string) =>
      inside.split(/ [-–—|] /u).every((part) => saysNothingOfTheRole(part, places)) ? "" : whole,
    )
    .replace(/ [hfmwdxn](?:\/[hfmwdxn]){1,3}(?=$| [-–—|]\s)/giu, "")
    .split(/( [-–—|] )/u);
  // Even entries are the title's parts and odd ones the marks between them.
  let start = 0;
  let end = parts.length - 1;
  while (start < end && saysNothingOfTheRole(parts[start] ?? "", places)) start += 2;
  while (end > start && saysNothingOfTheRole(parts[end] ?? "", places)) end -= 2;
  return (
    parts
      .slice(start, end + 1)
      .join("")
      .trim() || title
  );
}

/**
 * An application's name from its job: "Example Ledger - Data Engineer", or whichever of the
 * employer and the role the ad names. The employer comes first, so a list of applications reads
 * by company.
 */
export function applicationNameFromJob(job: {
  readonly role?: string | undefined;
  readonly employer?: string | undefined;
  readonly location?: string | undefined;
}): string | undefined {
  const role = flat(job.role);
  const parts = [
    flat(job.employer),
    role === "" ? "" : roleWithoutContract(role, job.location),
  ].filter((part) => part !== "");
  if (parts.length === 0) return undefined;
  const name = parts.join(" - ");
  return name.length <= applicationNameMaxLength
    ? name
    : `${name.slice(0, applicationNameMaxLength - 1).trimEnd()}…`;
}
