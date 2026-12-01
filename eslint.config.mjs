import eslint from "@eslint/js";

export default [
  {
    ignores: [
      "node_modules/**",
      "**/dist/**",
      "**/out/**",
      "**/.vite/**",
      "**/coverage/**",
      "**/*.{ts,tsx,json,jsonc,md,yml,yaml}",
    ],
  },
  eslint.configs.recommended,
  {
    files: ["**/*.{js,mjs,cjs}"],
    rules: {
      "no-console": "off",
    },
  },
  {
    // Metro and Babel read the phone app's config files as CommonJS in Node.
    files: ["apps/mobile/*.config.js"],
    languageOptions: {
      sourceType: "commonjs",
      globals: { require: "readonly", module: "writable", __dirname: "readonly" },
    },
  },
];
