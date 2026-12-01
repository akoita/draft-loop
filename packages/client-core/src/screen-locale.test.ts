import { i18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { afterEach, describe, expect, it } from "vitest";
import {
  activateScreenLocale,
  currentScreenLanguage,
  negotiateScreenLanguage,
} from "./screen-locale.js";

describe("the screen locale without React (#3363)", () => {
  afterEach(() => activateScreenLocale("en"));

  it("is English from the first import", () => {
    expect(i18n.locale).toBe("en");
    expect(currentScreenLanguage()).toBe("en");
  });

  it("loads the French catalog a phone host shares with the web", () => {
    activateScreenLocale("fr");
    expect(currentScreenLanguage()).toBe("fr");
    expect(i18n._(msg`Applications`)).toBe("Candidatures");
  });

  it("picks the saved language, then the first device language it has, then English", () => {
    expect(negotiateScreenLanguage("fr", ["en-US"])).toBe("fr");
    expect(negotiateScreenLanguage(null, ["de-DE", "fr-CA"])).toBe("fr");
    expect(negotiateScreenLanguage(undefined, ["de"])).toBe("en");
  });
});
