import type { ApiSchemas } from "@draft-loop/client-core/api-client";
import type { CareerCertification } from "./certifications-model.js";

/** What a chosen folder or a certificate in PDF gives, before the person adds it (#4359). */

export type CertificatePdf = ApiSchemas["CertificatePdf"];

export interface CertificationDraft {
  readonly key: string;
  /** Whether it is added with the others. */
  readonly chosen: boolean;
  readonly kind: "certification" | "course";
  readonly name: string;
  readonly issuer: string;
  readonly issuedOn: string;
  readonly expiresOn: string;
  readonly url: string;
  readonly credentialId?: string | undefined;
  /** Where the file is, inside the chosen folder. */
  readonly path?: string | undefined;
  /** The day the file was made, offered as a date and never taken by itself. */
  readonly fileDate?: string | undefined;
  /** Why it is not chosen from the start. */
  readonly doubt?: "unclear" | "listed" | undefined;
}

/** The HTML pattern of `2025`, `2025-07` or `2025-07-14`. */
export const datePattern =
  "(?:19|20)[0-9]{2}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12][0-9]|3[01]))?)?";

export const maximumFolderFiles = 300;
export const maximumFileBytes = 5 * 1024 * 1024;

const extension = (path: string) => /\.([a-z\d]{2,4})$/iu.exec(path)?.[1]?.toLowerCase() ?? "";

/** How a file is read; nothing for one that cannot be a certificate, such as a notebook. */
export function fileRole(path: string): "badge" | "pdf" | "picture" | undefined {
  // Hidden files and the copies macOS leaves beside each file.
  if (/(?:^|\/)(?:\.|__MACOSX\/)/u.test(path)) return undefined;
  switch (extension(path)) {
    case "pdf":
      return "pdf";
    case "jpg":
    case "jpeg":
    case "webp":
      return "picture";
    case "png":
    case "json":
    case "csv":
    case "jws":
    case "jwt":
      return "badge";
    default:
      return undefined;
  }
}

export const pathOf = (file: File) => (file.webkitRelativePath || file.name).normalize("NFC");

/** Letters and digits only, to compare two names. */
const plain = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const parts = (path: string) => {
  const folders = path.split("/");
  const stem = (folders.pop() ?? "").replace(/\.[a-z\d]{2,4}$/iu, "");
  return { stem, folders };
};

/**
 * Words of two or three that file names in different folders share, between dashes: most often
 * the person's own name, which is no part of a certification's.
 */
export function sharedWords(paths: readonly string[]): readonly string[] {
  const seen = new Map<string, Set<string>>();
  for (const path of paths) {
    const { stem, folders } = parts(path);
    for (const piece of stem.split(/[-_]/u)) {
      const words = piece.trim();
      if (!/^\p{L}+(?: \p{L}+){1,2}$/u.test(words)) continue;
      const places = seen.get(words) ?? new Set();
      seen.set(words, places.add(folders.join("/")));
    }
  }
  return [...seen].filter(([, places]) => places.size > 1).map(([words]) => words);
}

const edgeWord =
  "(?:certificat(?:e|ion)?|completion|dipl[oô]me?a?|badge|attestation|signed|sign[ée]|copy|copie|scan)";

/** Whether two words are the same but for accents and one letter, as in a name typed by hand. */
function nearly(one: string, other: string): boolean {
  const [a, b] = [plain(one), plain(other)].sort((x, y) => x.length - y.length);
  if (a === undefined || b === undefined || a.length < 4 || b.length - a.length > 1) return a === b;
  let at = 0;
  while (at < a.length && a[at] === b[at]) at += 1;
  return a.slice(a.length === b.length ? at + 1 : at) === b.slice(at + 1);
}

/** Drops a person's name where the file name starts or ends with it, also misspelled. */
function withoutPerson(name: string, person: string): string {
  const wanted = person.split(" ");
  const words = name.split(" ");
  const same = (part: readonly string[]) =>
    part.length === wanted.length && part.every((word, index) => nearly(word, wanted[index] ?? ""));
  if (words.length <= wanted.length) return name;
  if (same(words.slice(0, wanted.length))) return words.slice(wanted.length).join(" ");
  return same(words.slice(-wanted.length)) ? words.slice(0, -wanted.length).join(" ") : name;
}

/** A name from the file's own name, without ids, the person's name and the platform's. */
function nameFromStem(stem: string, issuer: string, shared: readonly string[]): string {
  let name = stem
    .replace(/_+/gu, " ")
    .replace(/(?:\bUC-)?[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}|\bUC-\w+/giu, " ");
  name = name.trim();
  // `reading-the-tides-certificate` uses dashes for spaces.
  if (!name.includes(" ")) name = name.replace(/-/gu, " ");
  for (const words of shared) {
    name = name.replace(new RegExp(`(?<!\\p{L})${escaped(words)}(?!\\p{L})`, "giu"), " ");
    name = withoutPerson(name.replace(/\s+/gu, " ").trim(), words);
  }
  if (issuer !== "") name = name.replace(new RegExp(`^\\s*${escaped(issuer)}\\b`, "iu"), " ");
  // A long number, or letters and digits mixed as in an id.
  name = name.replace(
    /(?<![\p{L}\d])(?:\d{6,}|(?=[a-z\d]*\d)(?=[a-z\d]*[a-z])[a-z\d]{10,})(?![\p{L}\d])/giu,
    " ",
  );
  const edges = new RegExp(
    `^(?:[\\s\\-–.,]|${edgeWord}\\b)+|(?:[\\s\\-–.,]|\\b${edgeWord}|\\(\\d+\\))+$`,
    "giu",
  );
  name = name.replace(edges, "").replace(/\s+/gu, " ").trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
}

const sameWords = (one: string, other: string) => ` ${plain(one)} `.includes(` ${plain(other)} `);
/** A folder of papers rather than of one issuer. */
const generalFolder =
  /certif|dipl[oô]m|document|download|formation|training|badge|desktop|bureau/iu;

/** The chosen folder's own name, when it is not a general one. */
const ownRoot = (root: string | undefined) =>
  root === undefined || generalFolder.test(root) ? "" : root;

/** The folder for one issuer: the first inside the chosen one, or the chosen one itself. */
function issuerFolder(path: string): string {
  const [root, first] = parts(path).folders;
  return first ?? ownRoot(root);
}

/** What the folders and the file's name say, for a certificate whose text names nothing. */
export function pathHints(
  path: string,
  shared: readonly string[] = [],
): { readonly name: string; readonly issuer: string } {
  const { stem, folders } = parts(path);
  const [root, ...inside] = folders;
  const issuer = issuerFolder(path);
  const own = nameFromStem(stem, issuer, shared);
  if (own.length >= 4) return { name: own, issuer };
  // `certificate-1784763543.pdf` says nothing, but the folder around it is named after the course.
  return {
    name: inside.at(-1) ?? "",
    issuer: inside.length > 1 ? (inside[0] ?? "") : inside.length === 1 ? ownRoot(root) : "",
  };
}

const coursePlace =
  /\b(?:udemy|coursera|scrimba|edx|openclassrooms|pluralsight|linkedin learning)\b/iu;
const courseName =
  /\b(?:LF[A-Z]\d{3}|course|training|introduction|fundamentals|cours|formation)\b/iu;

/** The details of one file: its own text first, then its folders and name. */
export function draftFrom(
  path: string,
  read: CertificatePdf | undefined,
  shared: readonly string[],
): CertificationDraft {
  const guess = read?.guess ?? {};
  const hints = pathHints(path, shared);
  const name = guess.name ?? hints.name;
  const folder = guess.name === undefined ? hints.issuer : issuerFolder(path);
  const issuer = guess.issuer ?? (sameWords(name, folder) ? "" : folder);
  const course = coursePlace.test(issuer) || courseName.test(name);
  const unclear = read?.certificate !== "yes" || name === "";
  return {
    key: path,
    chosen: !unclear,
    kind:
      guess.kind === "course" || (guess.expiresOn === undefined && course)
        ? "course"
        : "certification",
    name,
    issuer,
    issuedOn: guess.issuedOn ?? "",
    expiresOn: guess.expiresOn ?? "",
    url: guess.url ?? "",
    credentialId: guess.credentialId,
    path,
    fileDate: guess.issuedOn === undefined ? read?.fileDate : undefined,
    doubt: unclear ? "unclear" : undefined,
  };
}

const filled = ({ issuer, issuedOn, expiresOn, url }: CertificationDraft) =>
  [issuer, issuedOn, expiresOn, url].filter((value) => value !== "").length;

/**
 * One draft for each name, the most complete, with the chosen ones first. One the list already
 * holds under the same name starts unchosen, so a certification taken out does not come back.
 */
export function reviewOf(
  drafts: readonly CertificationDraft[],
  held: readonly Pick<CareerCertification, "name">[],
): readonly CertificationDraft[] {
  const names = new Set(held.map(({ name }) => plain(name)));
  const best = new Map<string, CertificationDraft>();
  for (const draft of drafts) {
    const key = plain(draft.name) || draft.key;
    const other = best.get(key);
    const better =
      other === undefined ||
      (draft.chosen === other.chosen ? filled(draft) > filled(other) : draft.chosen);
    if (better) best.set(key, draft);
  }
  // `Harbour Engineer signed` without a date is most often another copy of `Harbour Engineer`.
  const copy = (key: string, { issuedOn }: CertificationDraft) =>
    issuedOn === "" && [...best.keys()].some((other) => key.startsWith(`${other} `));
  const review = [...best].map(([key, draft]): CertificationDraft => {
    if (names.has(key)) return { ...draft, chosen: false, doubt: "listed" };
    return copy(key, draft) ? { ...draft, chosen: false, doubt: "unclear" } : draft;
  });
  return review.sort((one, other) => Number(other.chosen) - Number(one.chosen));
}

/** What new files gave, after a list that still waits; a file read again keeps its corrections. */
export function joinedDrafts(
  waiting: readonly CertificationDraft[],
  found: readonly CertificationDraft[],
  held: readonly Pick<CareerCertification, "name">[],
): readonly CertificationDraft[] {
  if (found.length === 0) return waiting;
  const keys = new Set(waiting.map(({ key }) => key));
  const names = new Set(waiting.map(({ name }) => plain(name)));
  const added = found.filter(
    ({ key, name }) => !keys.has(key) && (name === "" || !names.has(plain(name))),
  );
  return [...waiting, ...reviewOf(added, held)];
}

export const emptyDraft: CertificationDraft = {
  key: "typed",
  chosen: true,
  kind: "certification",
  name: "",
  issuer: "",
  issuedOn: "",
  expiresOn: "",
  url: "",
};

/** The body of the request that adds a draft, without its empty fields. */
export function entryOf(draft: CertificationDraft) {
  const { kind, issuer, issuedOn, expiresOn, url, credentialId } = draft;
  const given = { issuer, issuedOn, expiresOn, url, credentialId };
  return {
    kind,
    name: draft.name.trim(),
    ...Object.fromEntries(
      Object.entries(given).flatMap(([key, value]) => {
        const trimmed = value?.trim() ?? "";
        return trimmed === "" ? [] : [[key, trimmed]];
      }),
    ),
  };
}
