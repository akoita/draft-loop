import { describe, expect, it } from "vitest";

import { plainTextToHtml } from "./html.js";

describe("plainTextToHtml", () => {
  it("keeps paragraphs and line breaks, in the message's language, with no image", () => {
    const html = plainTextToHtml("Bonjour,\n\nLigne un\nLigne deux", "fr");

    expect(html).toContain('<html lang="fr">');
    expect(html).toContain("<p>Bonjour,</p>");
    expect(html).toContain("<p>Ligne un<br>\nLigne deux</p>");
    expect(html).not.toMatch(/<img/iu);
  });

  it("links each address and shows its host and path, never its query", () => {
    const html = plainTextToHtml(
      "Open it: https://app.example.test\nStop: https://app.example.test/v1/stop?member=m1&secret=s1",
      "en",
    );

    expect(html).toContain('<a href="https://app.example.test/">app.example.test</a>');
    expect(html).toContain(
      '<a href="https://app.example.test/v1/stop?member=m1&amp;secret=s1">app.example.test/v1/stop</a>',
    );
    expect(html).not.toMatch(/>[^<]*secret=/u);
  });

  it("leaves a sentence mark after a link outside it, and escapes the text", () => {
    const html = plainTextToHtml("See https://app.example.test/guide. <b>&</b>", "en");

    expect(html).toContain(
      '<a href="https://app.example.test/guide">app.example.test/guide</a>. &lt;b&gt;&amp;&lt;/b&gt;',
    );
  });
});
