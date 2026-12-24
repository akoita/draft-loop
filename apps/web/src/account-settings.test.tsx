import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AccountSettings } from "./account-settings.js";

describe("the account group of Settings", () => {
  it("shows the address and opens the sign-in and data pages", () => {
    const html = renderToStaticMarkup(
      <AccountSettings
        email="camille@example.com"
        signInSecurity="https://id.example.com/account"
        onAccount={() => undefined}
      />,
    );
    expect(html).toContain("camille@example.com");
    expect(html).toContain('href="https://id.example.com/account"');
    expect(html).toContain("opens in a new tab");
    expect(html).toContain("Your data");
    // The deletes stay on their own page.
    expect(html).not.toMatch(/<button[^>]*>Delete/u);
  });

  it("leaves out what the person cannot do", () => {
    const html = renderToStaticMarkup(<AccountSettings email="camille@example.com" />);
    expect(html).not.toContain("Sign-in security");
    expect(html).not.toContain("Your data");
  });
});
