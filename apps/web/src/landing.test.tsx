import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { Landing, legalLinks, WaitlistFormView } from "./landing.js";
import { OidcSignIn } from "./oidc-sign-in.js";
import {
  confirmWaitlist,
  joinWaitlist,
  waitlistConfirmUrl,
  waitlistNotice,
  waitlistUrl,
} from "./waitlist-model.js";

const answering = (status: number) =>
  vi.fn<typeof fetch>(
    async () => new Response(status === 202 ? '{"listed":true}' : "{}", { status }),
  );

describe("joining the waitlist (#2567)", () => {
  it("posts the trimmed email with consent and reads a new or listed email alike", async () => {
    const fetchImpl = answering(202);

    await expect(joinWaitlist("  ada@example.test ", fetchImpl)).resolves.toBe("listed");
    // The API answers a duplicate exactly as a new email, so the screen cannot tell them apart.
    await expect(joinWaitlist("ada@example.test", fetchImpl)).resolves.toBe("listed");

    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe(waitlistUrl);
    expect(JSON.parse(String(init?.body))).toEqual({ email: "ada@example.test", consent: true });
  });

  it("reads a server that asks for confirmation as check_inbox, and sends the language", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response('{"listed":true,"confirm":true}', { status: 202 }),
    );

    await expect(joinWaitlist("ada@example.test", fetchImpl, "fr")).resolves.toBe("check_inbox");
    const [, init] = fetchImpl.mock.calls[0] ?? [];
    expect(JSON.parse(String(init?.body))).toEqual({
      email: "ada@example.test",
      consent: true,
      locale: "fr",
    });
    expect(waitlistNotice("check_inbox")).toContain("check your inbox");
  });

  it.each([
    [400, "invalid"],
    [429, "rate_limited"],
    [500, "failed"],
  ] as const)("reads %i as %s", async (status, outcome) => {
    await expect(joinWaitlist("ada@example.test", answering(status))).resolves.toBe(outcome);
  });

  it("reads a network failure as failed", async () => {
    const offline = vi.fn<typeof fetch>(async () => {
      throw new TypeError("offline");
    });
    await expect(joinWaitlist("ada@example.test", offline)).resolves.toBe("failed");
  });
});

describe("confirming a waitlist email", () => {
  it.each([
    [200, "confirmed"],
    [404, "expired"],
    [429, "rate_limited"],
    [500, "failed"],
  ] as const)("reads %i as %s", async (status, outcome) => {
    const fetchImpl = answering(status);
    await expect(confirmWaitlist("synthetic-token-0123456789", fetchImpl)).resolves.toBe(outcome);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe(waitlistConfirmUrl);
    expect(JSON.parse(String(init?.body))).toEqual({ token: "synthetic-token-0123456789" });
  });

  it("says it is confirming while the link's token is checked", () => {
    const html = renderToStaticMarkup(
      <Landing
        signIn={<button type="button">Sign in</button>}
        confirmToken="synthetic-token-0123456789"
      />,
    );
    expect(html).toContain("Confirming your email address");
  });
});

describe("the landing page", () => {
  it("says what Redakloop is, that it is a test, and links the legal pages", () => {
    const html = renderToStaticMarkup(<Landing signIn={<button type="button">Sign in</button>} />);

    expect(html).toContain(
      "<h1>A CV for every job, built only from what you have really done.</h1>",
    );
    expect(html).toContain("drafts a CV and a cover letter");
    expect(html).toContain("An example with an invented person.");
    expect(html).toContain("free public test");
    expect(html).toContain("outside the EU");
    expect(html).toContain(`href="${legalLinks.privacy}"`);
    expect(html).toContain(`href="${legalLinks.terms}"`);
    expect(html).toContain("Join the waitlist");
    expect(html).not.toMatch(/<script/u);
  });

  it("keeps the button off until there is an email and consent", () => {
    const handlers = { onEmailChange: () => {}, onConsentChange: () => {}, onSubmit: () => {} };
    const empty = renderToStaticMarkup(
      <WaitlistFormView email="ada@example.test" consent={false} busy={false} {...handlers} />,
    );
    const ready = renderToStaticMarkup(
      <WaitlistFormView email="ada@example.test" consent busy={false} {...handlers} />,
    );

    expect(empty).toMatch(/<button type="submit" class="secondary" disabled="">/u);
    expect(ready).toMatch(/<button type="submit" class="secondary">/u);
  });

  it("replaces the form with the thanks once listed", () => {
    const html = renderToStaticMarkup(
      <WaitlistFormView
        email="ada@example.test"
        consent
        busy={false}
        outcome="listed"
        onEmailChange={() => {}}
        onConsentChange={() => {}}
        onSubmit={() => {}}
      />,
    );

    expect(html).toContain(waitlistNotice("listed"));
    expect(html).not.toContain("<form");
  });

  it("shows the plain sign-in when the beta is closed", () => {
    const closed = renderToStaticMarkup(<OidcSignIn onSignIn={() => {}} />);
    const open = renderToStaticMarkup(<OidcSignIn waitlist onSignIn={() => {}} />);

    expect(closed).not.toContain("Join the waitlist");
    expect(open).toContain("Join the waitlist");
    expect(open).toContain("Sign in");
  });

  it("keeps the page index.html paints first in step with the app's", () => {
    const text = (html: string) => html.replace(/<[^>]*>/gu, " ").replace(/\s+/gu, " ");
    const page = text(readFileSync(new URL("../index.html", import.meta.url), "utf8"));
    const app = renderToStaticMarkup(<Landing signIn={null} />);
    const pitch = /<h1>(.*?)<\/h1><p class="landing-lead">(.*?)<\/p>/u.exec(app);
    expect(page).toContain(pitch?.[1]);
    expect(page).toContain(pitch?.[2]);
  });

  it("draws one logo in the app, in the page painted first and in the icon file", () => {
    const shapes = (markup: string) =>
      [...markup.matchAll(/ (?:d|x|y|width|height|rx)="([^"]+)"/gu)].map((match) => match[1]);
    const drawing = (markup: string) =>
      shapes(/<svg[^>]*viewBox="0 0 32 32"[^>]*>(.*?)<\/svg>/su.exec(markup)?.[1] ?? "");
    const file = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
    const app = drawing(renderToStaticMarkup(<Landing signIn={null} />));

    expect(app.length).toBeGreaterThan(0);
    expect(drawing(file("../index.html"))).toEqual(app);
    expect(drawing(file("../public/showcase/mark.svg"))).toEqual(app);
  });

  it("greets a returning member with Sign in and folds the waitlist to a link", () => {
    const html = renderToStaticMarkup(<OidcSignIn waitlist returning onSignIn={() => {}} />);

    expect(html).toContain("Welcome back");
    expect(html).toContain("Sign in to pick up where you left off.");
    expect(html).not.toContain("Already invited?");
    expect(html).toContain("Not your account?");
    expect(html).toMatch(/<section aria-labelledby="landing-waitlist" hidden="">/u);
  });

  it("opens the waitlist for a returning browser that follows a confirmation link", () => {
    const html = renderToStaticMarkup(
      <Landing returning confirmToken="token" signIn={<button type="button">Sign in</button>} />,
    );

    expect(html).toContain("Welcome back");
    expect(html).not.toContain("Not your account?");
    expect(html).toMatch(/<section aria-labelledby="landing-waitlist">/u);
  });

  it("shows a new visitor the invitation text and the open waitlist", () => {
    const html = renderToStaticMarkup(<OidcSignIn waitlist onSignIn={() => {}} />);

    expect(html).toContain("Already invited?");
    expect(html).not.toContain("Not your account?");
    expect(html).toMatch(/<section aria-labelledby="landing-waitlist">/u);
  });
});
