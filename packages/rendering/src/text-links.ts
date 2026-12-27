import type { DraftArtifact } from "@draft-loop/schemas";

/*
 * The addresses in a line of a document (#4242), so an export can make them clickable. The text
 * is never changed: a link only covers the characters already there.
 */

export interface TextLink {
  /** The address as written, and where it starts in the text. */
  readonly text: string;
  readonly start: number;
  /** Where it leads. */
  readonly url: string;
}

const domain = String.raw`(?:[a-z0-9-]+\.)+[a-z]{2,24}`;
const addressPattern = new RegExp(
  String.raw`(?<![\w@./+-])(?:https?:\/\/[^\s<>"|]+|[\w.+-]+@${domain}|${domain}(?:\/[^\s<>"|]*)?)(?![\w@])`,
  "giu",
);
// A bare name must end like a web address: "Node.js" and "ASP.NET" are technologies.
const siteEnding = /\.(?:com|org|io|dev|app|ai|eu|fr|co|me|xyz|test)$/iu;

const sentenceMarks = new Set(".,;:!?'’”»");

/** An address without the punctuation of the sentence around it. */
function trimmed(address: string): string {
  // A bracket closed in the address belongs to it; one more closes the sentence's own.
  let unopened = address.split(")").length - address.split("(").length;
  let end = address.length;
  for (; end > 0; end -= 1) {
    const last = address.charAt(end - 1);
    if (last === ")" && unopened > 0) unopened -= 1;
    else if (!sentenceMarks.has(last)) break;
  }
  return address.slice(0, end);
}

function urlOf(address: string, bareNames: boolean): string | null {
  if (/^https?:\/\//iu.test(address)) return address;
  if (address.includes("@")) return `mailto:${address}`;
  const [host = "", ...path] = address.split("/");
  if (!siteEnding.test(host)) return null;
  // In a sentence "Socket.io" is a tool; with a path, or among contact details, it is an address.
  return path.join("/") !== "" || /^www\./iu.test(host) || bareNames ? `https://${address}` : null;
}

/**
 * The web and email addresses of a text, in order. `bareNames` also takes a site named without a
 * path, for lines that hold addresses, such as the contact line.
 */
export function textLinks(text: string, bareNames = false): readonly TextLink[] {
  return [...text.matchAll(addressPattern)].flatMap((match) => {
    const address = trimmed(match[0]);
    const url = urlOf(address, bareNames);
    // Only ASCII is valid in an address; the text keeps its own characters.
    return url === null
      ? []
      : [
          {
            text: address,
            start: match.index,
            url: url.replace(/[^\x21-\x7e]/gu, (character) => encodeURIComponent(character)),
          },
        ];
  });
}

const xmlEntities: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
};

/**
 * Whether a Word file's relationships lead outside the file to anything but an address the
 * document shows. A template, an image or an object loaded from elsewhere is never one.
 */
export function hasUnwrittenExternalLink(
  relationshipXml: readonly string[],
  artifact: DraftArtifact,
): boolean {
  const external = relationshipXml
    .flatMap((xml) => xml.match(/<Relationship\b[^>]*>/gu) ?? [])
    .filter((relationship) => /\bTargetMode\s*=\s*["']External["']/iu.test(relationship));
  if (external.length === 0) return false;
  const written = new Set(
    artifact.sections.flatMap(({ blocks }) =>
      blocks.flatMap(({ text }) => textLinks(text, true).map(({ url }) => url)),
    ),
  );
  return external.some((relationship) => {
    const target = /\bTarget\s*=\s*"([^"]*)"/u.exec(relationship)?.[1] ?? "";
    const url = target.replace(/&(?:amp|lt|gt|quot);/gu, (entity) => xmlEntities[entity] ?? entity);
    return !/\bType\s*=\s*"[^"]*\/hyperlink"/u.test(relationship) || !written.has(url);
  });
}
