import { type DocumentLanguage, documentLanguageLabel } from "@draft-loop/domain/document-language";
import { t } from "@lingui/core/macro";

import { formatLocale } from "./locale-format.js";

/** A document language's name in the screen's language: "French", or "français" in French. */
export function documentLanguageName(code: string): string {
  try {
    const name = new Intl.DisplayNames([formatLocale() ?? "en"], {
      type: "language",
      fallback: "none",
    }).of(code);
    return name ?? documentLanguageLabel(code);
  } catch {
    return documentLanguageLabel(code);
  }
}

/** The name a language choice shows, marked when the language is a preview. */
export function documentLanguageChoiceName(language: DocumentLanguage): string {
  const name = documentLanguageName(language.code);
  return language.preview ? t`${name} (preview)` : name;
}
