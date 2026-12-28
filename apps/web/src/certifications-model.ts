import {
  ApiRequestError,
  type ApiSchemas,
  describeError,
} from "@draft-loop/client-core/api-client";
import { formatLocale } from "@draft-loop/ui/locale-format";
import { plural, t } from "@lingui/core/macro";
import { consentRefusal } from "./consent-model.js";

/** What the Career evidence page says about certifications imported from files (#4230). */

export type CareerCertifications = ApiSchemas["CareerCertifications"];
export type CareerCertification = CareerCertifications["certifications"][number];
export type ImportCounts = ApiSchemas["CareerCertificationsImport"]["imported"];

export const certificationFileTypes = ".pdf,.json,.png,.jpg,.jpeg,.webp,.csv,.jws,.jwt,.txt";

/** Whether the server has no such feature, so the page shows nothing about it. */
export function certificationsOff(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === "certifications_off";
}

export function certificationsProblem(error: unknown): string {
  const consent = consentRefusal(error);
  if (consent !== undefined) return consent.message;
  if (error instanceof ApiRequestError) {
    if (error.status === 413) return t`This file is larger than 5 MB.`;
    switch (error.code) {
      case "no_profile":
        return t`Build your career profile first, then import your certifications.`;
      case "too_many_certifications":
        return t`At most 500 certifications can be kept.`;
      case "source_held_back":
        return t`The safety check held this file's text back, so nothing was added.`;
      case "file_image_without_badge":
        return t`This picture holds no badge data. Download the badge itself from the site that issued it.`;
      case "file_badge_details_elsewhere":
        return t`This badge file only holds a web address, not the certification's name. Use your LinkedIn list instead.`;
      case "file_badge_revoked":
        return t`This badge says its issuer withdrew it, so it was not added.`;
      case "file_archive":
        return t`This is a ZIP. Open it on your computer and choose the file Certifications.csv inside.`;
      case "file_too_many":
        return t`This file holds more than 300 certifications.`;
      case "file_unreadable":
        return t`This is not a badge file or a LinkedIn certifications list.`;
    }
  }
  return describeError(error);
}

/** Whether an error is about the file itself, and not about the account or the connection. */
export function isRefusedFile(error: unknown, code?: string): boolean {
  return (
    error instanceof ApiRequestError &&
    (code === undefined ? error.code.startsWith("file_") : error.code === code)
  );
}

export function leftOutText(files: number): string {
  return plural(files, {
    one: "# other file does not look like a certificate and was left out.",
    other: "# other files do not look like certificates and were left out.",
  });
}

/** One sentence for all the files the browser could not open, naming the first ones. */
export function unopenedText(paths: readonly string[]): string {
  const names = paths.slice(0, 3).join(", ") + (paths.length > 3 ? "…" : "");
  return plural(paths.length, {
    one: `# file could not be opened: ${names}. If it is kept in the cloud, open it once on your computer, then try again.`,
    other: `# files could not be opened: ${names}. If they are kept in the cloud, make them available on your computer, then try again.`,
  });
}

/** Whether an import or a removal changed what the profile holds between two answers. */
export function certificationsChanged(
  before: CareerCertifications,
  after: CareerCertifications,
): boolean {
  const held = ({ certifications }: CareerCertifications) =>
    JSON.stringify(
      certifications.map(({ id, held, inProfile, issuedOn, expiresOn }) =>
        held === "listed" ? [id] : [id, held, inProfile, issuedOn, expiresOn],
      ),
    );
  return held(before) !== held(after);
}

export const noCounts: ImportCounts = { added: 0, completed: 0, unchanged: 0, skipped: 0 };

export function addCounts(one: ImportCounts, other: ImportCounts): ImportCounts {
  return {
    added: one.added + other.added,
    completed: one.completed + other.completed,
    unchanged: one.unchanged + other.unchanged,
    skipped: one.skipped + other.skipped,
  };
}

/** What an import did, in short sentences. */
export function importText({ added, completed, unchanged, skipped }: ImportCounts): string {
  const parts = [
    ...(added === 0
      ? []
      : [
          plural(added, {
            one: "# certification added to your profile.",
            other: "# certifications added to your profile.",
          }),
        ]),
    ...(completed === 0
      ? []
      : [
          plural(completed, {
            one: "# already in your profile gained its missing dates.",
            other: "# already in your profile gained their missing dates.",
          }),
        ]),
    ...(unchanged === 0
      ? []
      : [
          plural(unchanged, {
            one: "# was already known, with nothing to add.",
            other: "# were already known, with nothing to add.",
          }),
        ]),
    ...(skipped === 0
      ? []
      : [
          plural(skipped, {
            one: "# line without a name was skipped.",
            other: "# lines without a name were skipped.",
          }),
        ]),
  ];
  return parts.length === 0 ? t`The file lists no certification.` : parts.join(" ");
}

/** A file's date as exactly as it was given: `2025`, `Jul 2025` or `3 Jul 2025`. */
export function certificationDate(date: string): string {
  const [, month, day] = date.split("-");
  if (month === undefined) return date;
  return new Intl.DateTimeFormat(formatLocale(), {
    year: "numeric",
    month: "short",
    ...(day === undefined ? {} : { day: "numeric" }),
    timeZone: "UTC",
  }).format(new Date(date));
}

/** The issuer and dates, in one line. */
export function certificationDetails({
  issuer,
  issuedOn,
  expiresOn,
  expired,
}: CareerCertification): string {
  const issued = issuedOn === undefined ? undefined : certificationDate(issuedOn);
  const until = expiresOn === undefined ? undefined : certificationDate(expiresOn);
  return [
    ...(issuer === undefined ? [] : [issuer]),
    ...(issued === undefined ? [] : [t`issued ${issued}`]),
    ...(until === undefined ? [] : [expired ? t`expired ${until}` : t`valid until ${until}`]),
  ].join(" · ");
}

/** How the profile holds it, when that needs saying. */
export function certificationStanding({
  held,
  inProfile,
  disagrees,
  profileText,
}: CareerCertification): string | undefined {
  if (held === "listed") {
    if (!inProfile) return t`Your profile no longer names it. Import the file again to add it.`;
    if (disagrees) {
      return t`Your profile gives another year, so nothing was changed: ${profileText ?? ""}`;
    }
    return t`Already in your profile: ${profileText ?? ""}`;
  }
  if (!inProfile) {
    return held === "completed"
      ? t`The dates from the file are not in your profile`
      : t`Not in your profile`;
  }
  return held === "completed"
    ? t`Already in your profile, which gained the dates from the file`
    : undefined;
}
