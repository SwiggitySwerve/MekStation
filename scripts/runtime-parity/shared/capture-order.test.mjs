// The capture's mocks must be registered before any product module loads. The Jest captures cannot be imported by plain
// Node, so this guards the import order in the source: in each runtime-parity module that loads product code, the
// relative ./install-mocks import comes before every `@/` (product) import, and the preview observer has no product
// import of its own (those live in preview-view.js, which sorts after ./install-mocks).
//   node --test scripts/runtime-parity/shared/capture-order.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
const require = createRequire(import.meta.url);
const importsOf = (file) =>
  [
    ...fs
      .readFileSync(path.join(here, file), 'utf8')
      .matchAll(/^import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gms),
  ].map((m) => m[1]);

test('status-observer imports ./install-mocks before any product module', () => {
  const imports = importsOf('status-observer.js');
  const mocks = imports.indexOf('./install-mocks');
  assert.ok(mocks >= 0, 'status-observer.js imports ./install-mocks');
  assert.deepEqual(
    imports.slice(0, mocks).filter((s) => s.startsWith('@/')),
    [],
  );
});

test('preview-observer imports ./install-mocks first and carries no product import; preview-view sorts after it', () => {
  const imports = importsOf('preview-observer.js');
  assert.equal(imports[0], './install-mocks');
  assert.deepEqual(
    imports.filter((s) => s.startsWith('@/')),
    [],
  );
  // The relative imports sort ./install-mocks < ./preview-view < ./status-observer, so a formatter keeps them in this order.
  const relative = imports.filter((s) => s.startsWith('./'));
  assert.deepEqual(relative, [...relative].sort());
  assert.ok(importsOf('preview-view.js').some((s) => s.startsWith('@/')));
});

// The capture files' own import order belongs to the formatter, which sorts `@/` imports above the relative
// observer import; a product import that reaches the mechBV calculator would then load it before the probe
// (#3493 r5: every reopen BV came back null). So both capture configs run install-mocks before anything else.
test('both capture configs register install-mocks first in setupFilesAfterEnv', () => {
  for (const config of [
    'config/jest/runtime-path-bv.config.js',
    'config/jest/runtime-roundtrip.config.js',
  ]) {
    const { setupFilesAfterEnv } = require(path.join(repoRoot, config));
    assert.equal(
      setupFilesAfterEnv?.[0],
      '<rootDir>/scripts/runtime-parity/shared/install-mocks.js',
      `${config} runs install-mocks first`,
    );
  }
});

test('the install-mocks module is imported by both observers and registers the mechBV calculator probe', () => {
  const source = fs.readFileSync(path.join(here, 'install-mocks.js'), 'utf8');
  assert.match(
    source,
    /jest\.mock\('@\/utils\/construction\/mechBV\/calculator'/,
  );
  assert.match(source, /export const probe/);
});
