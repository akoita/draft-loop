/**
 * The screens' translations without React (#3363): the compiled Lingui catalogs, the locales and
 * languages they cover, and the activation every screen string reads. The web and the phone app
 * share them; `packages/ui`'s `i18n.tsx` adds the React provider. English is active as soon as this
 * module loads, so a string read outside any provider is English.
 *
 * Catalogs are compiled at build time from `src/locales/<locale>/messages.po`.
 */
import { i18n, type Messages } from "@lingui/core";
import { messages as englishMessages } from "./locales/en/messages.js";
import { messages as frenchMessages } from "./locales/fr/messages.js";
import { pseudoMessages } from "./pseudo-locale.js";

/** The locales the screens can show; `pseudo` is for development only. */
export const screenLocales = ["en", "fr", "pseudo"] as const;
export type ScreenLocale = (typeof screenLocales)[number];

const catalogs: Readonly<Record<ScreenLocale, () => Messages>> = {
  en: () => englishMessages,
  fr: () => frenchMessages,
  pseudo: () => pseudoMessages(englishMessages),
};

export function isScreenLocale(value: string): value is ScreenLocale {
  return (screenLocales as readonly string[]).includes(value);
}

/** The languages a person can choose for the screens; the pseudo-locale is not one of them. */
export const screenLanguages = ["en", "fr"] as const;
export type ScreenLanguage = (typeof screenLanguages)[number];

export function isScreenLanguage(value: unknown): value is ScreenLanguage {
  return typeof value === "string" && (screenLanguages as readonly string[]).includes(value);
}

/** The language the screens show now, for a host that hands it to another service. */
export function currentScreenLanguage(): ScreenLanguage {
  return i18n.locale === "fr" ? "fr" : "en";
}

/** Makes a locale the active one for every screen string. */
export function activateScreenLocale(locale: ScreenLocale): void {
  if (i18n.locale === locale) return;
  i18n.loadAndActivate({ locale, messages: catalogs[locale]() });
}

activateScreenLocale("en");

/**
 * The screen language to show (#2328): the saved choice, else the first device, browser or
 * Electron language the screens have, else English. A regional tag such as `fr-CA` counts as its
 * language.
 */
export function negotiateScreenLanguage(
  saved: string | null | undefined,
  preferred: readonly string[],
): ScreenLanguage {
  if (isScreenLanguage(saved)) return saved;
  for (const tag of preferred) {
    const language = tag.toLowerCase().split("-")[0];
    if (isScreenLanguage(language)) return language;
  }
  return "en";
}
