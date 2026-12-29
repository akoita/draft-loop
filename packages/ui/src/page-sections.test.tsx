import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PageSection, type PageSectionLink, withSection } from "./page-sections.js";
import { foldedKey, readFolded, writeFolded } from "./remembered-fold.js";
import { shortListOf } from "./short-list.js";

const order = ["documents", "repositories", "certifications"];
const before = (left: string, right: string) => order.indexOf(left) < order.indexOf(right);
const link = (id: string, count?: number): PageSectionLink => ({ id, title: id, count });

describe("the sections a page announces", () => {
  it("keeps the page's order when a section appears late", () => {
    const links = ["certifications", "documents", "repositories"].reduce<
      readonly PageSectionLink[]
    >((known, id) => withSection(known, link(id), before), []);
    expect(links.map(({ id }) => id)).toEqual(order);
  });

  it("updates a known section in place", () => {
    const links = [link("documents", 1), link("certifications")];
    expect(withSection(links, link("documents", 2), before)).toEqual([
      link("documents", 2),
      link("certifications"),
    ]);
  });
});

describe("PageSection", () => {
  it("is a heading that folds its content and names its count", () => {
    const html = renderToStaticMarkup(
      <PageSection id="documents" title="Your documents" count={12}>
        <p>Files</p>
      </PageSection>,
    );
    expect(html).toMatch(/<h2[^>]*><button type="button" aria-expanded="true"/u);
    expect(html).toContain('<span class="page-section-count">12</span>');
  });

  it("shows no count for an empty section", () => {
    const html = renderToStaticMarkup(
      <PageSection id="documents" title="Your documents" count={0}>
        <p>None</p>
      </PageSection>,
    );
    expect(html).not.toContain("page-section-count");
  });
});

describe("remembered folds", () => {
  function memory(initial?: string) {
    let held = initial ?? null;
    return {
      getItem: () => held,
      setItem: (key: string, value: string) => {
        expect(key).toBe(foldedKey);
        held = value;
      },
    };
  }

  it("remembers each folded id and forgets it once opened", () => {
    const storage = memory();
    writeFolded(storage, "documents", true);
    writeFolded(storage, "menu-applications", true);
    writeFolded(storage, "documents", false);
    expect(readFolded(storage)).toEqual(["menu-applications"]);
  });

  it.each(["not json", '{"documents":true}', "[1,null]"])("reads %s as nothing folded", (raw) => {
    expect(readFolded(memory(raw))).toEqual([]);
  });

  it("opens everything without storage", () => {
    expect(readFolded(undefined)).toEqual([]);
  });
});

describe("a short list", () => {
  const items = (count: number) => Array.from({ length: count }, (_, index) => index);

  it("shows the first rows of a long list", () => {
    expect(shortListOf(items(12))).toEqual([0, 1, 2, 3, 4]);
  });

  it("never hides a single row behind a button", () => {
    expect(shortListOf(items(6))).toHaveLength(6);
    expect(shortListOf(items(7))).toHaveLength(5);
  });
});
