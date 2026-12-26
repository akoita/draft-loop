import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ReviewLinkNotice,
  type SwitchAccount,
  SwitchAccountContext,
} from "./review-link-notice.js";

const render = (account: SwitchAccount | null) =>
  renderToStaticMarkup(
    <SwitchAccountContext.Provider value={account}>
      <ReviewLinkNotice onKeepLink={() => undefined} onDismiss={() => undefined} />
    </SwitchAccountContext.Provider>,
  );

describe("a link to a review this account cannot open", () => {
  it("names the account in use and offers to switch, without saying the review exists", () => {
    const html = render({ email: "alex@example.com", signOut: () => undefined });
    expect(html).toContain("You are signed in as alex@example.com.");
    expect(html).toContain("Switch account");
    expect(html).toContain("Dismiss");
    expect(html).not.toMatch(/exist|belongs|not found/u);
  });

  it("offers the switch without an address when the account has none", () => {
    const html = render({ email: undefined, signOut: () => undefined });
    expect(html).not.toContain("signed in as");
    expect(html).toContain("Switch account");
  });

  it("offers no switch where there are no accounts", () => {
    expect(render(null)).not.toContain("Switch account");
  });
});
