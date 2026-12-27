import { defineConfig } from "@lingui/cli";
import { formatter } from "@lingui/format-po";

/**
 * The shared screens' message catalogs (#2321, ADR 0012). English is the source.
 * The development pseudo-locale is worked out from it (`client-core/src/pseudo-locale.ts`).
 */
export default defineConfig({
  sourceLocale: "en",
  locales: ["en", "fr"],
  fallbackLocales: { default: "en" },
  catalogs: [
    {
      path: "<rootDir>/packages/client-core/src/locales/{locale}/messages",
      include: [
        "<rootDir>/packages/ui/src",
        "<rootDir>/packages/client-core/src",
        "<rootDir>/apps/web/src",
        "<rootDir>/apps/mobile/src",
        "<rootDir>/apps/mobile/app",
      ],
      exclude: ["**/*.test.ts", "**/*.test.tsx", "**/node_modules/**"],
    },
  ],
  format: formatter({ lineNumbers: false }),
  compileNamespace: "ts",
});
