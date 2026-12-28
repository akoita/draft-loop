import { inflateSync } from "node:zlib";

import { csvRows } from "./csv-rows.js";

/**
 * The certifications a person's own file states (#4228): a digital badge in the Open Badges
 * format, as JSON or inside a PNG image, or the certifications list of a LinkedIn data export.
 * The file is only read: no address in it is ever requested, and nothing here says that the
 * issuer confirmed it.
 */

export type CertificationKind = "certification" | "course";

export interface FoundCertification {
  readonly kind: CertificationKind;
  readonly name: string;
  readonly issuer?: string | undefined;
  /** `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, as exactly as the file says. */
  readonly issuedOn?: string | undefined;
  readonly expiresOn?: string | undefined;
  readonly url?: string | undefined;
  readonly credentialId?: string | undefined;
}

export type CertificationFileProblem =
  /** A certificate in PDF holds no badge data, and its text does not say reliably what is what. */
  | "pdf"
  /** An image without badge data, such as a screenshot. */
  | "image-without-badge"
  /** The badge names its details only by an address, which is never requested. */
  | "badge-details-elsewhere"
  | "badge-revoked"
  /** A ZIP: the export has to be opened first. */
  | "archive"
  | "too-many"
  | "unreadable";

export type CertificationFileResult =
  | {
      readonly origin: "badge" | "linkedin";
      readonly certifications: readonly FoundCertification[];
      /** Rows without a name, which nothing can be made of. */
      readonly skipped: number;
    }
  | { readonly problem: CertificationFileProblem };

export const maximumCertificationFileBytes = 5 * 1024 * 1024;
export const maximumCertificationsPerFile = 300;
const maximumBadgeTextBytes = 256 * 1024;

type Json = Readonly<Record<string, unknown>>;
const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** One line of plain text, or nothing. */
function text(value: unknown, limit = 200): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const cleaned = String(value)
    .replace(/[\p{Cc}\p{Cf}<>|]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  return cleaned === "" ? undefined : cleaned.slice(0, limit).trim();
}

/** An https address without credentials; anything else is left out. */
function address(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 500) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && url.username === "" && url.password === ""
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The public page of a Credly badge. LinkedIn keeps addresses under Credly's former name and a
 * badge file gives the one for programs; all three hold the same badge id.
 */
function badgePage(url: string | undefined): string | undefined {
  const id =
    /^https:\/\/(?:www\.)?(?:credly|youracclaim)\.com\/(?:badges|api\/v1\/obi\/v3\/open_badge_credentials)\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})(?:[/?#]|$)/u.exec(
      url ?? "",
    )?.[1];
  return id === undefined ? url : `https://www.credly.com/badges/${id}`;
}

const months = [
  ["jan"],
  ["feb", "fev"],
  ["mar"],
  ["apr", "avr"],
  ["may", "mai"],
  ["jun", "juin"],
  ["jul", "juil"],
  ["aug", "aou"],
  ["sep"],
  ["oct"],
  ["nov"],
  ["dec"],
];

/** A date as exactly as it is written: a day, a month or a year. Anything unclear is left out. */
export function certificationDate(value: unknown): string | undefined {
  if (typeof value === "number") {
    // Open Badges 1 wrote dates as Unix seconds.
    const at = new Date(value * 1_000);
    return Number.isNaN(at.getTime()) ? undefined : at.toISOString().slice(0, 10);
  }
  if (typeof value !== "string") return undefined;
  const written = value.trim();
  const iso = /^((?:19|20)\d{2})(?:-(\d{2})(?:-(\d{2}))?)?(?:T.*)?$/u.exec(written);
  if (iso !== null) {
    const [, year, month, day] = iso;
    if (month === undefined) return year;
    if (Number(month) < 1 || Number(month) > 12) return undefined;
    if (day === undefined) return `${year}-${month}`;
    const at = new Date(`${year}-${month}-${day}T00:00:00Z`);
    return !Number.isNaN(at.getTime()) && at.getUTCDate() === Number(day)
      ? `${year}-${month}-${day}`
      : undefined;
  }
  const plain = written.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const named = /^(?:(\d{1,2})\s+)?([a-z]{3,9})\.?\s+(?:(\d{1,2}),\s*)?((?:19|20)\d{2})$/u.exec(
    plain,
  );
  if (named === null) return undefined;
  const [, before, word = "", after, year] = named;
  const index = months.findIndex((names) => names.some((name) => word.startsWith(name)));
  if (index < 0) return undefined;
  const month = String(index + 1).padStart(2, "0");
  const day = before ?? after;
  return day === undefined
    ? `${year}-${month}`
    : certificationDate(`${year}-${month}-${day.padStart(2, "0")}`);
}

const courseWords =
  /\b(?:course|training|fundamentals|foundations|introduction|intro|bootcamp|workshop|essentials|completion|skill badge|learning path|specialization|formation|cours|initiation)\b/iu;
const certificationWords = /\b(?:certified|certification|certifie|licen[cs]e|chartered)\b/iu;

/** A Linux Foundation course code, or a platform whose badges are for courses and labs. */
const courseCode = /^LF[A-Z]\d{3}\b/u;
const courseIssuer = /\bskills boost\b/iu;

/** A short course is kept apart from a certification, so it does not crowd it out of a CV. */
function kindOf(
  name: string,
  issuer: string | undefined,
  expires: boolean,
  stated?: string,
): CertificationKind {
  if (stated !== undefined && /course|assignment|microcredential/iu.test(stated)) return "course";
  if (stated !== undefined && /certification|license/iu.test(stated)) return "certification";
  if (courseCode.test(name) || courseIssuer.test(issuer ?? "")) return "course";
  if (expires || certificationWords.test(name.normalize("NFD").replace(/\p{M}/gu, ""))) {
    return "certification";
  }
  return courseWords.test(name) ? "course" : "certification";
}

/** One certification from loose values, cleaned; nothing without a name. */
export function givenCertification(input: {
  readonly name: unknown;
  readonly issuer?: unknown;
  readonly issuedOn?: unknown;
  readonly expiresOn?: unknown;
  readonly url?: unknown;
  readonly credentialId?: unknown;
  readonly type?: string | undefined;
}): FoundCertification | undefined {
  const name = text(input.name);
  if (name === undefined) return undefined;
  const issuer = text(input.issuer);
  const issuedOn = certificationDate(input.issuedOn);
  const expiresOn = certificationDate(input.expiresOn);
  const url = badgePage(address(input.url));
  // Some platforms fill the number with the address, or with a piece of it.
  const number = text(input.credentialId, 120);
  const credentialId = number?.includes("/") === true ? undefined : number;
  return {
    kind: kindOf(name, issuer, expiresOn !== undefined, input.type),
    name,
    ...(issuer === undefined ? {} : { issuer }),
    ...(issuedOn === undefined ? {} : { issuedOn }),
    ...(expiresOn === undefined ? {} : { expiresOn }),
    ...(url === undefined ? {} : { url }),
    ...(credentialId === undefined ? {} : { credentialId }),
  };
}

/** The address of a page about the badge: one under `/api/` answers a program, not a reader. */
function page(value: unknown): string | undefined {
  const found = badgePage(address(value));
  return found === undefined || /\/api\//u.test(new URL(found).pathname) ? undefined : found;
}

/** The certificate number an Open Badges 3 credential gives as a piece of evidence (#4250). */
function numberIn(evidence: unknown): unknown {
  const entries = Array.isArray(evidence) ? evidence : [evidence];
  return entries.filter(isRecord).find(({ genre }) => genre === "IdEvidence")?.description;
}

const nameOf = (value: unknown) => (isRecord(value) ? value.name : undefined);
const first = (value: unknown) => (Array.isArray(value) ? value[0] : value);

/** One badge: an Open Badges 1 or 2 assertion, or an Open Badges 3 credential. */
function badge(value: unknown): FoundCertification | CertificationFileProblem {
  if (!isRecord(value)) return "unreadable";
  if (value.revoked === true) return "badge-revoked";
  const subject = first(value.credentialSubject);
  if (isRecord(subject)) {
    const achievement = first(subject.achievement);
    const held = isRecord(achievement) ? achievement : {};
    const found = givenCertification({
      name: held.name ?? value.name,
      issuer: nameOf(value.issuer) ?? nameOf(held.creator),
      issuedOn: value.validFrom ?? value.issuanceDate ?? value.awardedDate,
      expiresOn: value.validUntil ?? value.expirationDate,
      url: page(value.id),
      credentialId: numberIn(value.evidence),
      type: text(held.achievementType),
    });
    return (
      found ?? (typeof subject.achievement === "string" ? "badge-details-elsewhere" : "unreadable")
    );
  }
  if (value.badge === undefined) return "unreadable";
  if (typeof value.badge === "string") return "badge-details-elsewhere";
  const verify = isRecord(value.verify) ? value.verify.url : undefined;
  return (
    givenCertification({
      name: nameOf(value.badge),
      issuer: nameOf(isRecord(value.badge) ? value.badge.issuer : undefined),
      issuedOn: value.issuedOn,
      expiresOn: value.expires,
      url: [value.evidence, value.id, verify].find((entry) => page(entry) !== undefined),
    }) ?? "unreadable"
  );
}

/** The JSON a badge's text holds: itself, or the payload of a signed badge. */
function badgeJson(content: string): unknown {
  const trimmed = content.replace(/^\uFEFF/u, "").trim();
  const signed = /^[\w-]+\.([\w-]+)\.[\w-]+$/u.exec(trimmed);
  try {
    const parsed: unknown = JSON.parse(
      signed === null ? trimmed : Buffer.from(signed[1] ?? "", "base64url").toString("utf8"),
    );
    // A signed credential may sit inside its token's `vc` claim.
    return signed !== null && isRecord(parsed) && isRecord(parsed.vc) ? parsed.vc : parsed;
  } catch {
    return undefined;
  }
}

function badges(content: string): CertificationFileResult {
  if (/^https?:\/\/\S+$/u.test(content.trim())) return { problem: "badge-details-elsewhere" };
  const parsed = badgeJson(content);
  if (parsed === undefined) return { problem: "unreadable" };
  const list = Array.isArray(parsed) ? parsed : [parsed];
  if (list.length > maximumCertificationsPerFile) return { problem: "too-many" };
  const read = list.map(badge);
  const certifications = read.filter((entry) => typeof entry !== "string");
  if (certifications.length === 0) {
    return { problem: read.find((entry) => typeof entry === "string") ?? "unreadable" };
  }
  return { origin: "badge", certifications, skipped: read.length - certifications.length };
}

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The badge text of a PNG's `openbadges` or `openbadgecredential` chunk. */
function badgeTextInPng(bytes: Buffer): string | undefined {
  let at = pngSignature.length;
  while (at + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString("latin1", at + 4, at + 8);
    const end = at + 8 + length;
    if (end + 4 > bytes.length) return undefined;
    if (type === "iTXt" || type === "tEXt") {
      const data = bytes.subarray(at + 8, end);
      const keyEnd = data.indexOf(0);
      const keyword = data.toString("latin1", 0, Math.max(keyEnd, 0));
      if (keyword === "openbadges" || keyword === "openbadgecredential") {
        if (type === "tEXt") return data.toString("utf8", keyEnd + 1);
        const compressed = data[keyEnd + 1] === 1;
        const languageEnd = data.indexOf(0, keyEnd + 3);
        const translatedEnd = languageEnd < 0 ? -1 : data.indexOf(0, languageEnd + 1);
        if (translatedEnd < 0) return undefined;
        const body = data.subarray(translatedEnd + 1);
        try {
          return (
            compressed ? inflateSync(body, { maxOutputLength: maximumBadgeTextBytes }) : body
          ).toString("utf8");
        } catch {
          return undefined;
        }
      }
    }
    if (type === "IEND") return undefined;
    at = end + 4;
  }
  return undefined;
}

const columns = {
  name: ["name", "nom", "certification", "title"],
  issuer: ["authority", "issuer", "issuing organization", "organisme", "organization"],
  issued: ["started on", "issued on", "issue date", "issued", "date"],
  expires: ["finished on", "expires on", "expiration date", "expiry date", "expires"],
  url: ["url", "credential url", "link"],
  credentialId: ["license number", "licence number", "credential id"],
} as const;

/** LinkedIn's `Certifications.csv`, also when a spreadsheet saved it with other separators. */
function linkedinList(content: string): CertificationFileResult {
  const source = content.replace(/^\uFEFF/u, "");
  const head = source.slice(0, source.search(/[\r\n]|$/u));
  const separator = [",", ";", "\t"].reduce((best, candidate) =>
    head.split(candidate).length > head.split(best).length ? candidate : best,
  );
  const rows = csvRows(source, separator);
  const header = rows?.[0]?.map((cell) => cell.trim().toLowerCase());
  if (rows === undefined || header === undefined) return { problem: "unreadable" };
  const place = (names: readonly string[]) =>
    names.map((name) => header.indexOf(name)).find((index) => index >= 0);
  const at = {
    name: place(columns.name),
    issuer: place(columns.issuer),
    issued: place(columns.issued),
    expires: place(columns.expires),
    url: place(columns.url),
    credentialId: place(columns.credentialId),
  };
  // A name column alone could be any list, such as contacts.
  if (at.name === undefined || at.issuer === undefined) return { problem: "unreadable" };
  const entries = rows.slice(1);
  if (entries.length > maximumCertificationsPerFile) return { problem: "too-many" };
  const cell = (row: readonly string[], index: number | undefined) =>
    index === undefined ? undefined : row[index];
  const certifications = entries.flatMap(
    (row) =>
      givenCertification({
        name: cell(row, at.name),
        issuer: cell(row, at.issuer),
        issuedOn: cell(row, at.issued),
        expiresOn: cell(row, at.expires),
        url: cell(row, at.url),
        credentialId: cell(row, at.credentialId),
      }) ?? [],
  );
  if (certifications.length === 0) return { problem: "unreadable" };
  return {
    origin: "linkedin",
    certifications,
    skipped: entries.length - certifications.length,
  };
}

/** Reads a file by its content, whatever its name says. */
export function readCertificationFile(bytes: Uint8Array): CertificationFileResult {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buffer.length === 0 || buffer.length > maximumCertificationFileBytes) {
    return { problem: "unreadable" };
  }
  if (buffer.toString("latin1", 0, 5) === "%PDF-") return { problem: "pdf" };
  if (buffer.toString("latin1", 0, 4) === "PK\u0003\u0004") return { problem: "archive" };
  if (pngSignature.every((byte, index) => buffer[index] === byte)) {
    const held = badgeTextInPng(buffer);
    return held === undefined ? { problem: "image-without-badge" } : badges(held);
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return { problem: "image-without-badge" };
  const utf16 = buffer[0] === 0xff && buffer[1] === 0xfe;
  let content: string;
  try {
    content = new TextDecoder(utf16 ? "utf-16le" : "utf-8", { fatal: true }).decode(buffer);
  } catch {
    // A spreadsheet on Windows may save a CSV in its older encoding.
    content = new TextDecoder("windows-1252").decode(buffer);
  }
  if (content.includes("\u0000")) return { problem: "unreadable" };
  const start = content.replace(/^\uFEFF/u, "").trimStart();
  return /^[[{]/u.test(start) || /^(?:https?:\/\/\S+|[\w-]+\.[\w-]+\.[\w-]+)\s*$/u.test(start)
    ? badges(content)
    : linkedinList(content);
}
