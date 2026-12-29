import {
  certificationDate,
  type FoundCertification,
  givenCertification,
} from "./certification-file.js";
import { extractPdfText } from "./pdf-text.js";

/**
 * What a certificate in PDF seems to say (#4358). A PDF names nothing: its lines are laid out for
 * the eye, so this is a guess that only fills in a form. The person checks it before it counts.
 */

export type CertificateGuess = Partial<FoundCertification>;

export interface CertificatePdf {
  /**
   * Whether the file looks like a certificate. `unclear` when its text cannot be read, `no` for
   * slides, guides, terms and score reports.
   */
  readonly certificate: "yes" | "unclear" | "no";
  readonly guess: CertificateGuess;
  /** The day the file was made: often, but not always, the day of the certificate. */
  readonly fileDate?: string | undefined;
}

/** A certificate says little; a guide, an exam report or slides say more. */
const longestCertificate = 1_600;
const shortestText = 60;
const certificateWords =
  /\b(?:certif\p{L}*|diplom\p{L}*|diplôm\p{L}*|atteste\p{L}*|accomplishment|achievement|(?:has|have) (?:successfully )?(?:completed|passed)|successfully (?:completed|passed))/iu;
const failedWords =
  /\b(?:did not (?:pass|achieve|meet)|not passed|(?:result|grade|status|outcome)\s*:?\s*fail\p{L}*|échoué|non admis)/iu;

const datePattern =
  /\b(?:(?:19|20)\d{2}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/(?:19|20)\d{2}|\d{1,2}(?:st|nd|rd|th|er)?\s+\p{L}{3,9}\.?\s+(?:19|20)\d{2}|\p{L}{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+(?:19|20)\d{2}|\p{L}{3,9}\.?\s+(?:19|20)\d{2})\b/giu;
const endWords = /\b(?:expir\p{L}*|valid (?:until|through|to)|valable jusqu)/iu;

/** What follows these words is most often the name of the certification or course. */
const leads =
  /\b(?:successfully (?:completed|passed)(?: the (?:course|training|exam(?:ination)?))?|(?:for|has|have) (?:completed|completing|passed|passing)(?: the (?:course|training|exam(?:ination)?))?|(?:for the|certificate of) completion of|be recognized as an?|earned the|a suivi(?: avec succès)?(?: (?:la formation|le cours))?|de fin de la formation|a (?:réussi|terminé)(?: (?:la formation|le cours|l['’]examen))?)\s*:?\s*/iu;
const sentence =
  /\b(?:acknowledges|certif(?:y|ies) that|certifie que|requirements|awarded to|presented to|décerné|this is to|date|signature|instructor|director|president|ceo|verify|https?:)\b/iu;
const courseText = /\b(?:certificate of completion|course|non-credit|training|formation|cours)\b/iu;
const certifiedName = /\bcertifi(?:ed|cation|é)/iu;
const nameWords =
  /\b(?:administrator|agents?|analyst|architect|associate|course|developer|engineer|essentials|expert|foundations?|fundamentals|introduction|practitioner|professional|specialist|specialization)\b/iu;

/** `an online course authorized by Example Cloud and offered through Example Campus`. */
const offered =
  /^an? (?:online|non-credit)\b.*?\bauthorized by (.{2,80}?)(?: and offered through\b|$)/iu;
/** `Ada Example, President and CEO, Example Group`: a signature names who issues it. */
const signed =
  /\b(?:president|chief executive officer|ceo|chair(?:man|woman|person)?|executive director)(?: (?:and|&) (?:ceo|president|founder))?(?:,| of) (\p{Lu}[^,;:]{2,60})$/iu;
/** `at the Example 9 Certified level`. */
const level = /\bat the (.{3,80}? Certified) level\b/iu;
const genericTitle =
  /^(?:certificat\p{L}*|attestation|diplôme|diploma|untitled|document|microsoft word)\b(?: (?:of|de)\b.*)?$|\.\p{L}{3,4}$/iu;

const isName = (line: string) =>
  line.length >= 4 &&
  line.length <= 120 &&
  /\p{L}{3}/u.test(line) &&
  !/^certificat\p{L}*(?: (?:of|de) \p{L}+)?$/iu.test(line) &&
  !/\bcertified$/iu.test(line) &&
  !line.endsWith(":") &&
  !sentence.test(line) &&
  line.replace(datePattern, "").trim() === line;

function nameIn(lines: readonly string[], title: string | undefined): string | undefined {
  const course = lines.findIndex((line) => /^an? (?:online|non-credit)\b/iu.test(line));
  const [before = "", above = ""] = [lines[course - 1], lines[course - 2]];
  if (course > 0 && isName(before)) {
    // A long name's last words stand on a line of their own.
    return before.split(" ").length <= 2 && above.length > 25 && isName(above)
      ? `${above} ${before}`
      : before;
  }
  const held = level.exec(lines.join(" "))?.[1];
  if (held !== undefined) return held;
  for (const [index, line] of lines.entries()) {
    const lead = leads.exec(line);
    if (lead === null) continue;
    const rest = line
      .slice(lead.index + lead[0].length)
      .replace(/^(?:the|:)\s+/iu, "")
      .replace(/[.,]$/u, "");
    const next = [rest, lines[index + 1] ?? ""].map((each) => each.trim()).find(isName);
    if (next === undefined) continue;
    // `Example Certified Developer -` goes on with the next line.
    const more = lines[lines.indexOf(next, index) + 1];
    return / [-–]$/u.test(next) && more !== undefined && isName(more) ? `${next} ${more}` : next;
  }
  if (title !== undefined && !genericTitle.test(title) && isName(title)) return title;
  return lines.find((line) => nameWords.test(line) && isName(line));
}

/** `22/07/2026` when only one order of day and month is possible; anything else as it is. */
function plainDate(written: string): string | undefined {
  const slashes = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/u.exec(written);
  if (slashes === null) return written;
  const [one, two] = [Number(slashes[1]), Number(slashes[2])];
  if (one <= 12 && two <= 12 && one !== two) return undefined;
  const [month, day] = one > 12 ? [two, one] : [one, two];
  return `${slashes[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function datesIn(lines: readonly string[]): Pick<FoundCertification, "issuedOn" | "expiresOn"> {
  const text = lines.join("\n");
  const dates = [...text.matchAll(datePattern)]
    .map(([written]) =>
      certificationDate(
        plainDate(written)
          ?.replace(/(\d)(?:st|nd|rd|th|er)\b/iu, "$1")
          .replace(/^(\p{L}+\.?\s+\d{1,2})\s+/u, "$1, "),
      ),
    )
    .filter((date) => date !== undefined)
    .sort();
  const [first, last] = [dates[0], dates.at(-1)];
  // Labels and values often come apart, so the order in time tells the two dates.
  if (first !== undefined && first !== last && endWords.test(text)) {
    return { issuedOn: first, expiresOn: last };
  }
  return first === last ? { issuedOn: first } : {};
}

function linkIn(text: string, raw: string): string | undefined {
  const links = [
    ...[...raw.matchAll(/\/URI\s*\((https:[^()\\\s]{1,500})\)/gu)].map(([, link]) => link),
    ...(text.match(/https:\/\/[^\s<>()]+/gu) ?? []),
  ].filter((link) => link !== undefined);
  return links.find((link) => /verif|credential|certificat|badge|accomplish/iu.test(link));
}

/** The title in the file's own description. */
function titleIn(raw: string): string | undefined {
  const written = /\/Title\s*\(((?:\\[\s\S]|[^\\()]){1,400})\)/u.exec(raw)?.[1];
  if (written === undefined) return undefined;
  const bytes = Buffer.from(written.replace(/\\([()\\])/gu, "$1"), "latin1");
  const title =
    bytes[0] === 0xfe && bytes[1] === 0xff && bytes.length % 2 === 0
      ? Buffer.from(bytes.subarray(2)).swap16().toString("utf16le")
      : bytes.toString("latin1");
  return title.replace(/\s+/gu, " ").trim() || undefined;
}

export function readCertificatePdf(bytes: Uint8Array): CertificatePdf {
  const raw = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
  const made = /\/CreationDate\s*\(D:(\d{4})(\d{2})(\d{2})/u.exec(raw);
  const fileDate = made === null ? undefined : certificationDate(made.slice(1).join("-"));
  const dated = fileDate === undefined ? {} : { fileDate };
  let text: string;
  try {
    text = extractPdfText(bytes).trim();
  } catch {
    // Encrypted or damaged: the person fills the form in.
    return { certificate: "unclear", guess: {}, ...dated };
  }
  const title = titleIn(raw);
  const pages = Number(/\/Type\s*\/Pages\b[^>]{0,600}?\/Count\s+(\d+)/u.exec(raw)?.[1] ?? 1);
  if (text.length > longestCertificate || pages > 2 || failedWords.test(text)) {
    return { certificate: "no", guess: {}, ...dated };
  }
  const worded = certificateWords.test(text);
  // A page that is a picture has next to no text.
  const pictured = text.replace(/\s/gu, "").length < shortestText;
  if (!worded && !pictured) return { certificate: "no", guess: {}, ...dated };
  const lines = text
    .split("\n")
    .map((line) => line.replace(/\s+/gu, " ").trim())
    .filter((line) => line !== "");
  const name = nameIn(lines, title)?.replace(/ exam(?:ination)?\.?$/iu, "");
  const issuer = lines
    .map(
      (line) =>
        /^(.{2,60}) Certified$/u.exec(line)?.[1] ??
        offered.exec(line)?.[1] ??
        signed.exec(line)?.[1]?.replace(/\.$/u, ""),
    )
    .find(Boolean);
  const course = courseText.test(`${title ?? ""}\n${text}`) && !certifiedName.test(name ?? "");
  const {
    name: _,
    kind,
    ...rest
  } = givenCertification({
    name: name ?? "-",
    type: course ? "course" : undefined,
    issuer,
    ...datesIn(lines),
    url: linkIn(text, raw),
  }) ?? { name: "-", kind: undefined };
  return {
    certificate: "yes",
    guess: {
      ...rest,
      // Without a name or a word about a course, nothing tells the two apart.
      ...(kind === undefined || (name === undefined && !course) ? {} : { kind }),
      ...(name === undefined ? {} : { name }),
    },
    ...dated,
  };
}
