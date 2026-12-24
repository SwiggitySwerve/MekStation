/* eslint-disable @typescript-eslint/no-require-imports -- Jest loads this file as CommonJS */
'use strict';

// A CSS module under Jest: every class name is its own value, so tests can
// assert class names. `__esModule` is false so that a default import gets this
// object; the string '__esModule' would make it the string 'default'.
module.exports = new Proxy(
  {},
  { get: (_target, key) => (key === '__esModule' ? false : key) },
);
