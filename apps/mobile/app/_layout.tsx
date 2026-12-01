import {
  activateScreenLocale,
  negotiateScreenLanguage,
} from "@draft-loop/client-core/screen-locale";
import { getLocales } from "expo-localization";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

// The phone's own language when the screens have it, else English, as on the web.
activateScreenLocale(
  negotiateScreenLanguage(
    null,
    getLocales().map((locale) => locale.languageTag),
  ),
);

export default function RootLayout() {
  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }} />
    </>
  );
}
