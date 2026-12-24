import { documentLanguages } from "@draft-loop/domain/document-language";
import { i18n } from "@lingui/core";
import { afterEach, describe, expect, it } from "vitest";

import { documentLanguageChoiceName, documentLanguageName } from "./document-language-name.js";

const locale = i18n.locale;

describe("a document language's name", () => {
  afterEach(() => i18n.activate(locale));

  it("reads in the screen's language", () => {
    i18n.activate("en");
    expect(documentLanguageName("fr")).toBe("French");
    i18n.activate("fr");
    expect(documentLanguageName("fr")).toBe("français");
  });

  it("marks a preview and keeps a code it cannot name", () => {
    i18n.activate("en");
    expect(documentLanguages.map(documentLanguageChoiceName)).toContain("German (preview)");
    expect(documentLanguageName("not a code")).toBe("not a code");
  });
});
