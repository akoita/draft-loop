import { describe, expect, it, vi } from "vitest";

import { desktopBrowserSignIn } from "./desktop-browser-sign-in.js";

function hook(savedSession: string | null = null) {
  return {
    redirectUri: "http://127.0.0.1:5000/sign-in",
    savedSession,
    signIn: vi.fn(async () => "?code=abc"),
    save: vi.fn(),
    clear: vi.fn(),
  };
}

const scopeWith = (browserSignIn: unknown) => ({
  draftLoopDesktop: { host: "desktop", browserSignIn },
});

function tabStorage() {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  };
}

describe("desktopBrowserSignIn", () => {
  it("is absent in a browser and in a desktop app without the hook", () => {
    expect(desktopBrowserSignIn({})).toBeUndefined();
    expect(desktopBrowserSignIn({ draftLoopDesktop: { host: "desktop" } })).toBeUndefined();
    expect(desktopBrowserSignIn(scopeWith({ ...hook(), signIn: 1 }))).toBeUndefined();
  });

  it("hands back the provider's answer", async () => {
    const desktop = hook();
    expect(await desktopBrowserSignIn(scopeWith(desktop))?.signIn("https://id.test/")).toBe(
      "?code=abc",
    );
    expect(desktop.signIn).toHaveBeenCalledWith("https://id.test/");
  });

  it("starts from the kept session and keeps only that entry", () => {
    const desktop = hook("kept");
    const tab = tabStorage();
    const storage = desktopBrowserSignIn(scopeWith(desktop))?.storage(() => tab, "session");

    expect(storage?.getItem("session")).toBe("kept");
    expect(storage?.getItem("attempt")).toBeNull();

    storage?.setItem("attempt", "state");
    expect(desktop.save).not.toHaveBeenCalled();
    storage?.setItem("session", "renewed");
    expect(desktop.save).toHaveBeenCalledWith("renewed");
    expect(storage?.getItem("session")).toBe("renewed");

    storage?.removeItem("session");
    expect(desktop.clear).toHaveBeenCalledOnce();
    expect(storage?.getItem("session")).toBeNull();
  });
});
