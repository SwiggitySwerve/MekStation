// Turbopack loader for zod's `v4/locales/index.js` in browser bundles (the rule
// is in next.config.ts). zod exports that barrel as `z.locales`, so a bundle
// keeps every translation in it. The app reads no locale but English, which
// `v4/classic/schemas.js` also imports directly and registers as the default.
// The barrel becomes its own English line; `z.locales.<other>` is then
// undefined in the browser.
module.exports = function zodEnglishLocales(source) {
  const english = source.split('\n').find((line) => /\bas en \}/.test(line));
  if (!english) {
    throw new Error(
      `zod-english-locales-loader: no English export in ${this.resourcePath}`,
    );
  }
  return `${english}\n`;
};
