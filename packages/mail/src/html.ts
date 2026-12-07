/**
 * The HTML part of a plain-text message (#3588). Sent alone, a text message reaches Brevo's own
 * text-to-HTML conversion, and mail filters score that badly: one HTML part with bare, long links.
 * This renders the same words as a small, image-free HTML document: one paragraph per block, line
 * breaks kept, and each link shown as its host and path, never its query string.
 */

const urlPattern = /https:\/\/[^\s<>"]+/gu;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** The words a link shows: its host and path, without a query or a trailing sentence mark. */
function linkLabel(url: URL): string {
  const path = url.pathname === "/" ? "" : url.pathname;
  return `${url.host}${path}`;
}

function renderLine(line: string): string {
  let html = "";
  let last = 0;
  for (const match of line.matchAll(urlPattern)) {
    let raw = match[0];
    // A sentence mark right after a link belongs to the sentence, not the link.
    while (/[.,;:!?)]$/u.test(raw)) raw = raw.slice(0, -1);
    const start = match.index;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      continue;
    }
    html += escapeHtml(line.slice(last, start));
    html += `<a href="${escapeHtml(url.href)}">${escapeHtml(linkLabel(url))}</a>`;
    last = start + raw.length;
  }
  return html + escapeHtml(line.slice(last));
}

/** A complete HTML document for a plain-text message, in the message's language. */
export function plainTextToHtml(text: string, lang: string): string {
  const paragraphs = text
    .split(/\n{2,}/u)
    .map((block) => block.trim())
    .filter((block) => block !== "")
    .map((block) => `<p>${block.split("\n").map(renderLine).join("<br>\n")}</p>`);
  return [
    "<!DOCTYPE html>",
    `<html lang="${escapeHtml(lang)}">`,
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>',
    '<body style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2328">',
    ...paragraphs,
    "</body>",
    "</html>",
  ].join("\n");
}
