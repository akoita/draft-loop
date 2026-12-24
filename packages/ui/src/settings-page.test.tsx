import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SettingsPage, SettingsRow } from "./settings-page.js";

describe("SettingsPage", () => {
  const html = renderToStaticMarkup(
    <SettingsPage
      groups={[
        { id: "display", title: "Display and language", content: <p>Theme</p> },
        { id: "account", title: "Account", content: <p>Signed in</p> },
      ]}
    />,
  );

  it("gives each group a card named by its heading, in order", () => {
    const names = [...html.matchAll(/<h2 id="([^"]+)"[^>]*>([^<]+)/gu)];
    expect(names.map(([, , title]) => title)).toEqual(["Display and language", "Account"]);
    for (const [, id] of names) expect(html).toContain(`aria-labelledby="${id}"`);
  });

  it("lists the same groups beside the cards", () => {
    const nav = html.slice(0, html.indexOf("</nav>"));
    expect(nav.match(/<button/gu)).toHaveLength(2);
    expect(nav).toContain(">Account</button>");
  });
});

describe("SettingsRow", () => {
  it("says a notice aloud only when there is one", () => {
    const row = (notice: string | null) =>
      renderToStaticMarkup(
        <SettingsRow title="Models" detail="A writes, B reviews" notice={notice} />,
      );
    expect(row(null)).not.toContain('role="status"');
    expect(row("Choose another model.")).toMatch(/role="status">Choose another model\./u);
  });
});
