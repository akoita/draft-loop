// Expo's preset, plus Lingui's macro so the app's strings and the client core's compile to catalog
// lookups (ADR 0012).
module.exports = (api) => {
  api.cache(true);
  return {
    presets: ["babel-preset-expo"],
    plugins: ["@lingui/babel-plugin-lingui-macro"],
  };
};
