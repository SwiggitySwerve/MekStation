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
 * A test that names `isolateModules`, `resetModules` or `doMock` depends on when
 * a module loads: an import first used after the isolated block would come from
 * the wrong registry. Such a test file sets a flag before its own imports, and
 * every module it loads then loads its imports at once.
 *
 * SWC takes the exact specifiers to defer, so they are read from each file. A
 * `from '...'` inside a string or comment only names a specifier no import uses.
 */
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const swcJest = require('@swc/jest');

const FROM = /\bfrom\s*(['"])([^'"\n]+)\1/g;
const EAGER_FILE =
  /[\\/]__tests__[\\/]|\.(?:test|spec|test-helpers|test-support)\.[jt]sx?$|[\\/]jest\.setup\./;

/** The specifiers SWC may defer in `source`; none for a test or setup file. */
function lazySpecifiers(source, file) {
  if (EAGER_FILE.test(file)) return [];
  return [...new Set(Array.from(source.matchAll(FROM), (match) => match[2]))];
}

const REGISTRY_CALL = /\b(?:isolateModules|resetModules|doMock)/;
const FLAG = 'globalThis.__MEKSTATION_EAGER_IMPORTS__';
/** SWC writes one such function per deferred import, after the exports. */
const DEFERRED = /^function (_\w+)\(\) \{\n {4}const data = /gm;

/** Add the flag, or the code that obeys it, without moving a line. */
function withEagerFlag(result, source, lazy) {
  const { code } = result;
  if (lazy.length === 0) {
    if (!REGISTRY_CALL.test(source)) return result;
    return { ...result, code: `${FLAG} = true;${code}` };
  }
  const deferred = [...code.matchAll(DEFERRED)];
  if (deferred.length === 0) return result;
  const at = deferred[0].index;
  const calls = deferred.map(([, name]) => `${name}();`).join('');
  return {
    ...result,
    code: `${code.slice(0, at)}if (${FLAG}) {${calls}}${code.slice(at)}`,
  };
}

/** This file's text: a change here must not meet results it made before. */
const SELF = createHash('sha1').update(readFileSync(__filename)).digest('hex');

/**
 * Source maps go into their own file, which Jest opens for a stack trace. Left
 * inside the code, as `@swc/jest` does by default, they are two thirds of the
 * text that every test file reads, checks and compiles again. A coverage run
 * keeps them inside: the instrumenter finds the map only there, and without it
 * stack traces name the wrong lines.
 */
function createTransformer(options) {
  const eager = swcJest.createTransformer(options);
  const transformerFor = (lazy, jest) =>
    swcJest.createTransformer({
      ...options,
      ...(lazy.length > 0 && { module: { ...options.module, lazy } }),
      ...(!jest.instrument && { sourceMaps: true }),
    });
  return {
    canInstrument: eager.canInstrument,
    process(source, file, jest) {
      const lazy = lazySpecifiers(source, file);
      const result = transformerFor(lazy, jest).process(source, file, jest);
      return withEagerFlag(result, source, lazy);
    },
    async processAsync(source, file, jest) {
      const lazy = lazySpecifiers(source, file);
      const result = await transformerFor(lazy, jest).processAsync(
        source,
        file,
        jest,
      );
      return withEagerFlag(result, source, lazy);
    },
    // The specifiers are part of the options, so they are in the key too.
    getCacheKey: (source, file, jest) =>
      transformerFor(lazySpecifiers(source, file), jest).getCacheKey(
        source,
        file,
        jest,
      ) + SELF.slice(0, 8),
  };
}

module.exports = { createTransformer, lazySpecifiers };
