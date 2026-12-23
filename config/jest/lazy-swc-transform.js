/* eslint-disable @typescript-eslint/no-require-imports -- Jest loads this file as CommonJS */
'use strict';

/**
 * `@swc/jest`, with imports in non-test files evaluated on first use.
 *
 * Jest evaluates every imported module again for every test file. A test of one
 * function used to run the module bodies of its whole import closure: the
 * equipment catalog, every Zod contract, the engine behind a barrel. That was
 * over a third of all unit CPU time. SWC's `module.lazy` turns
 * `import { a } from './a'` into a `require('./a')` at the first use of `a`.
 *
 * Kept as written:
 *   - test files, `__tests__` helpers and setup files stay eager, so a test
 *     still loads what it imports before its first line, in the same order,
 *     under the same mocks, timers and environment;
 *   - `import './x'` (side effects) and `export * from './x'` are always eager
 *     in SWC's output.
 *
 * SWC takes the exact specifiers to defer, so they are read from each file. A
 * `from '...'` inside a string or comment only names a specifier no import uses.
 */
const swcJest = require('@swc/jest');

const FROM = /\bfrom\s*(['"])([^'"\n]+)\1/g;
const EAGER_FILE =
  /[\\/]__tests__[\\/]|\.(?:test|spec|test-helpers|test-support)\.[jt]sx?$|[\\/]jest\.setup\./;

/** The specifiers SWC may defer in `source`; none for a test or setup file. */
function lazySpecifiers(source, file) {
  if (EAGER_FILE.test(file)) return [];
  return [...new Set(Array.from(source.matchAll(FROM), (match) => match[2]))];
}

function createTransformer(options) {
  const eager = swcJest.createTransformer(options);
  const transformerFor = (source, file) => {
    const lazy = lazySpecifiers(source, file);
    if (lazy.length === 0) return eager;
    return swcJest.createTransformer({
      ...options,
      module: { ...options.module, lazy },
    });
  };
  // The specifiers are part of the options, so they are in the cache key too.
  return {
    canInstrument: eager.canInstrument,
    process: (source, file, jest) =>
      transformerFor(source, file).process(source, file, jest),
    processAsync: (source, file, jest) =>
      transformerFor(source, file).processAsync(source, file, jest),
    getCacheKey: (source, file, jest) =>
      transformerFor(source, file).getCacheKey(source, file, jest),
  };
}

module.exports = { createTransformer, lazySpecifiers };
