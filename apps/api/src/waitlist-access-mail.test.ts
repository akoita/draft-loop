import { describe, expect, it, vi } from "vitest";

import { createApiMail } from "./api-mail.js";
import {
  createWaitlistAccessMailer,
  waitlistAccessLink,
  waitlistAccessMessage,
} from "./waitlist-access-mail.js";

const serviceUrl = "https://app.example.test";

describe("the waitlist's already-have-access email", () => {
  it("links straight to sign-in, with no secret", () => {
    expect(waitlistAccessLink(serviceUrl)).toBe(`${serviceUrl}/#welcome`);
  });

  it("speaks the visitor's language and says how to get a password", () => {
    const english = waitlistAccessMessage({ serviceUrl, locale: "en" });
    const french = waitlistAccessMessage({ serviceUrl, locale: "fr" });
    const both = waitlistAccessMessage({ serviceUrl });

    expect(english.subject).toBe("You already have access to Redakloop");
    expect(english.text).toContain(waitlistAccessLink(serviceUrl));
    expect(english.text).toContain("Forgot password");
    expect(french.subject).toBe("Vous avez déjà accès à Redakloop");
    expect(french.text).toContain("Mot de passe oublié");
    expect(both.text.indexOf("Bonjour")).toBeLessThan(both.text.indexOf("Hello"));
  });

  it("sends under its own template, never logging the address", async () => {
    const send = vi.fn(async () => undefined);
    const lines: unknown[] = [];
    const mailer = createWaitlistAccessMailer(
      createApiMail(
        {
          from: "beta@mail.example.test",
          keySecret: "projects/p/secrets/k/versions/1",
          serviceUrl,
        },
        { send, log: (line) => lines.push(line) },
      ),
    );

    await expect(mailer({ email: "ada@example.test", locale: "en" })).resolves.toBe(true);

    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: "ada@example.test" }));
    expect(JSON.stringify(lines)).toContain("waitlist_access");
    expect(JSON.stringify(lines)).not.toContain("ada@");
  });
});
