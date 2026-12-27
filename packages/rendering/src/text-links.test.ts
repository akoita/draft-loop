import type { DraftArtifact } from "@draft-loop/schemas";
import { describe, expect, it } from "vitest";

import { inspectControlledDocument, renderArtifact } from "./index.js";
import { fixtureGeneratedAt } from "./synthetic-cv.fixture.js";
import { textLinks } from "./text-links.js";

const urls = (text: string, bareNames?: boolean) =>
  textLinks(text, bareNames).map(({ url }) => url);

describe("the addresses of a text", () => {
  it("finds web and email addresses without the punctuation around them", () => {
    expect(
      urls("See https://example.com/a_(b), (github.com/example/map) or robin@example.com."),
    ).toEqual([
      "https://example.com/a_(b)",
      "https://github.com/example/map",
      "mailto:robin@example.com",
    ]);
  });

  it("takes a bare site name only where addresses are listed", () => {
    expect(urls("Robin | example.dev", true)).toEqual(["https://example.dev"]);
    expect(urls("Wrote the chat with Socket.io and Node.js.")).toEqual([]);
    expect(urls("Node.js | ASP.NET | v2.5 | and/or", true)).toEqual([]);
  });

  it("reads a long run of repeated characters without slowing down", () => {
    const started = performance.now();
    for (const part of ["!", ")", "a-", "a+", "a.", "-"]) {
      textLinks(`https://example.com/${part.repeat(50_000)}x`);
      textLinks(part.repeat(50_000));
    }
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("writes an address in ASCII", () => {
    expect(urls("https://example.com/é")).toEqual(["https://example.com/%C3%A9"]);
  });
});

const block = (id: string, type: "paragraph" | "bullet", text: string) => ({
  id,
  type,
  text,
  claimIds: [],
});
const artifact = {
  schemaVersion: 1,
  id: "artifact-links",
  version: 1,
  parentVersionId: null,
  createdAt: fixtureGeneratedAt,
  language: "en",
  sections: [
    {
      id: "header",
      kind: "header",
      title: "Header",
      order: 0,
      blocks: [
        block("name", "paragraph", "Robin Placeholder"),
        block("contact", "paragraph", "robin@example.com | example.dev | Sample City"),
      ],
    },
    {
      id: "projects",
      kind: "projects",
      title: "Projects",
      order: 1,
      blocks: [
        block("map", "paragraph", "Parcel Map | Demo & map | github.com/example/map?a=1&b=2"),
        block("bullet", "bullet", "Draws parcels, read more at https://example.com/map."),
        block("plain", "bullet", "Uses Node.js."),
      ],
    },
  ],
  claims: [],
  decisions: [],
} as unknown as DraftArtifact;
const targets = [
  "mailto:robin@example.com",
  "https://example.dev",
  "https://github.com/example/map?a=1&b=2",
  "https://example.com/map",
];

describe.each(["modern", "classic", "compact"])("clickable addresses in %s", (templateId) => {
  const options = { generatedAt: fixtureGeneratedAt, allowUnbackedClaims: true, templateId };

  it("links each address in the PDF over its own text", () => {
    const rendered = renderArtifact(artifact, "pdf", options);
    const raw = new TextDecoder("latin1").decode(rendered.content);
    const links = [
      ...raw.matchAll(/\/Subtype \/Link \/Rect \[([^\]]*)\].*?\/URI \(([^)]*)\) >>/gu),
    ].map(([, rect = "", url]) => ({ url, rect: rect.split(" ").map(Number) }));
    expect(links.map(({ url }) => url)).toEqual(targets);
    for (const { rect } of links) {
      const [left = 0, bottom = 0, right = 0, top = 0] = rect;
      expect(right - left).toBeGreaterThan(30);
      expect(left).toBeGreaterThan(0);
      expect(right).toBeLessThan(596);
      expect(top - bottom).toBeLessThan(14);
    }
    expect(raw).toMatch(/\/Annots \[\d+ 0 R \d+ 0 R \d+ 0 R \d+ 0 R\]/u);
    expect(inspectControlledDocument(rendered).pageCount).toBe(1);
  });

  it("links each address in the Word file and keeps the text", () => {
    const rendered = renderArtifact(artifact, "docx", options);
    const raw = new TextDecoder().decode(rendered.content);
    const external = [...raw.matchAll(/Target="([^"]*)" TargetMode="External"/gu)].map(
      ([, target = ""]) => target.replaceAll("&amp;", "&"),
    );
    expect(external).toEqual(targets);
    const linked = [...raw.matchAll(/<w:hyperlink r:id="(\w+)"[^>]*>.*?<w:t[^>]*>([^<]*)</gu)];
    expect(linked.map(([, id]) => id)).toEqual(["rIdLink1", "rIdLink2", "rIdLink3", "rIdLink4"]);
    expect(linked[2]?.[2]).toBe("github.com/example/map?a=1&amp;b=2");
    expect(() => inspectControlledDocument(rendered)).not.toThrow();
  });
});
