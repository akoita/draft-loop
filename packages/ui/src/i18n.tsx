/**
 * The shared screens' translations (#2321). Every screen string goes through Lingui's catalog:
 * `t` from `@lingui/core/macro` for text and attributes, compiled at build time from
 * `packages/client-core/src/locales/<locale>/messages.po`. English is active from the first render, so a screen
 * outside {@link ScreensI18nProvider} still reads its English text.
 *
 * The host picks the locale and passes it to the provider; this module reads no browser or
 * host setting of its own.
 */

import {
  activateScreenLocale,
  isScreenLocale,
  type ScreenLanguage,
  type ScreenLocale,
} from "@draft-loop/client-core/screen-locale";
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import {
  Children,
  cloneElement,
  createContext,
  isValidElement,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
} from "react";

export {
  activateScreenLocale,
  currentScreenLanguage,
  isScreenLanguage,
  isScreenLocale,
  negotiateScreenLanguage,
  type ScreenLanguage,
  type ScreenLocale,
  screenLanguages,
  screenLocales,
} from "@draft-loop/client-core/screen-locale";

/**
 * The locale a development host asks for with `?locale=pseudo`; anything else is English. A
 * production host passes its own choice instead.
 */
export function screenLocaleFromSearch(search: string): ScreenLocale {
  const asked = new URLSearchParams(search).get("locale") ?? "";
  return isScreenLocale(asked) ? asked : "en";
}

interface ScreenLocaleChoice {
  readonly locale: ScreenLocale;
  /** Changes and saves the screen language; absent when the host offers no choice. */
  readonly choose?: (language: ScreenLanguage) => void;
}

const ScreenLocaleContext = createContext<ScreenLocaleChoice>({ locale: "en" });

/** The active screen locale and, when the host offers one, the way to change it. */
export function useScreenLocale(): ScreenLocaleChoice {
  return useContext(ScreenLocaleContext);
}

/**
 * The children as new elements with the same type, key and props. A host passes its screens once,
 * so without this React would skip them when only the locale changes, and text already on screen
 * would keep the old language until a refresh. A new element re-renders its component, and so
 * every screen below it, while keeping its state.
 */
export function rerenderedChildren(children: ReactNode): ReactNode {
  return Children.map(children, (child) => (isValidElement(child) ? cloneElement(child) : child));
}

/**
 * Renders the screens in a locale, re-rendering them when it changes, and marks the page's
 * language for assistive technology and spelling. With `onChoose`, the screens offer the choice.
 */
export function ScreensI18nProvider({
  locale = "en",
  onChoose,
  children,
}: {
  readonly locale?: ScreenLocale;
  readonly onChoose?: (language: ScreenLanguage) => void;
  readonly children: ReactNode;
}) {
  activateScreenLocale(locale);
  useEffect(() => {
    activateScreenLocale(locale);
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale === "pseudo" ? "en" : locale;
    }
  }, [locale]);
  return (
    <I18nProvider i18n={i18n}>
      <ScreenLocaleContext.Provider
        value={onChoose === undefined ? { locale } : { locale, choose: onChoose }}
      >
        {rerenderedChildren(children)}
      </ScreenLocaleContext.Provider>
    </I18nProvider>
  );
}

/**
 * Passes each choice the screens make on to `onChoose` as well, such as a signed-in member's saved
 * setting on the server. A choice made outside it, such as applying that saved setting, is not.
 */
export function ScreenLanguageChoiceListener({
  onChoose,
  children,
}: {
  readonly onChoose: (language: ScreenLanguage) => void;
  readonly children: ReactNode;
}) {
  const { locale, choose } = useScreenLocale();
  const value = useMemo<ScreenLocaleChoice>(
    () =>
      choose === undefined
        ? { locale }
        : {
            locale,
            choose: (language) => {
              choose(language);
              onChoose(language);
            },
          },
    [locale, choose, onChoose],
  );
  return <ScreenLocaleContext.Provider value={value}>{children}</ScreenLocaleContext.Provider>;
}
