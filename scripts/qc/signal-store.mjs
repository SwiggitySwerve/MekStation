/**
 * `collectAstSignals` (ast-signals.mjs) and `commentRanges` (source-scanner.ts)
 * through the shared parse store.
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { blankRanges } from './comment-ranges.cjs';
import { openParseStore } from './parse-store.cjs';

const require = createRequire(import.meta.url);
const local = (name) => fileURLToPath(new URL(name, import.meta.url));
const PARSER = local('./ast-signals.mjs');
const SCANNER = local('./source-scanner.ts');

// Both load TypeScript, so they run only when a file has to be parsed.
const parse = (suffix, text) =>
  require(PARSER).collectAstSignals(`file${suffix}`, text);
const findComments = (suffix, text) => {
  const { commentRanges, parseSource } = require(SCANNER);
  return commentRanges(parseSource(`file${suffix}`, text));
};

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

/** `of` returns one file's text with its comments blanked and its lines kept. */
export function openCommentStore() {
  const store = openParseStore('comments', [SCANNER]);
  return {
    of: (relFile, text) =>
      blankRanges(text, store.get(relFile, text, findComments)),
    save: () => store.save(),
  };
}
