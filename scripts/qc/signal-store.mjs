/** `collectAstSignals` (ast-signals.mjs) through the shared parse store. */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { openParseStore } from './parse-store.cjs';

const require = createRequire(import.meta.url);
const local = (name) => fileURLToPath(new URL(name, import.meta.url));
const PARSER = local('./ast-signals.mjs');

/** Loads TypeScript, so it runs only when a file has to be parsed. */
const parse = (suffix, text) =>
  require(PARSER).collectAstSignals(`file${suffix}`, text);

/** `of` returns one file's signals; `save` keeps the new ones for later runs. */
export function openSignalStore() {
  const store = openParseStore('signals', [
    PARSER,
    local('./test-reset-hooks.mjs'),
  ]);
  return {
    of: (relFile, text) => store.get(relFile, text, parse),
    save: () => store.save(),
  };
}
